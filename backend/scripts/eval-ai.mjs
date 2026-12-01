#!/usr/bin/env node
/**
 * AI quality evaluation against a RUNNING backend (spec success criteria):
 *   SC-002 parse accuracy  — upload each resume in test/fixtures/resumes with a <name>.expected.json ground truth
 *   SC-004 0 fabrications  — independently re-check every AI-written bullet/summary with the guardrail
 *   SC-005 score lift      — mean (scoreAfter - scoreBefore) across resume × JD pairs
 *   SC-006 latency         — p95 generation time (< 60 s)
 *   SC-007 page fit        — share of 1-page targets that fit on 1 page (>= 95%)
 *
 * Usage (from backend/):
 *   npm run build
 *   EVAL_API=http://localhost:4000/api/v1 node scripts/eval-ai.mjs [--out report.json]
 * Works with AI_FAKE=true (pipeline smoke test) or a real OPENAI_API_KEY (the actual benchmark).
 * For the spec's thresholds extend the fixtures to >= 20 resumes and >= 30 resume/JD pairs.
 * Creates a throwaway account and deletes it at the end. Never prints resume content.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const API = process.env.EVAL_API ?? 'http://localhost:4000/api/v1';
const FIXTURES = join(import.meta.dirname, '..', 'test', 'fixtures');
const outIndex = process.argv.indexOf('--out');
const OUT = outIndex > 0 ? process.argv[outIndex + 1] : null;

const { FabricationGuardrail } = await import('../dist/ai/guardrails/fabrication.guardrail.js').catch(() => {
  console.error('Build first: npm run build');
  process.exit(1);
});
const guardrail = new FabricationGuardrail();

let token = '';
async function api(method, path, body, { raw = false, form = null } = {}) {
  const headers = { 'X-Requested-With': 'fetch' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
  if (raw) return res;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${data?.code ?? ''}`);
  return data;
}

async function waitJob(jobId, timeoutMs = 180_000) {
  const start = Date.now();
  for (;;) {
    const job = await api('GET', `/jobs/${jobId}`);
    if (job.status === 'succeeded' || job.status === 'failed') return { job, ms: Date.now() - start };
    if (Date.now() - start > timeoutMs) throw new Error(`job ${jobId} timed out`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

const norm = (s) => (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const percentile = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)] : 0);

/** SC-002: fraction of ground-truth fields the parser got right. */
function parseAccuracy(draft, expected) {
  const checks = [];
  checks.push(norm(draft.contact.fullName?.value) === norm(expected.fullName));
  checks.push(norm(draft.contact.email?.value) === norm(expected.email));
  for (const e of expected.experiences) {
    const got = draft.experiences.find((x) => norm(x.company.value) === norm(e.company));
    checks.push(!!got);
    checks.push(norm(got?.title.value) === norm(e.title));
    checks.push(got?.startDate.value === e.startDate);
    checks.push((got?.endDate?.value ?? null) === e.endDate);
    checks.push((got?.bullets.length ?? 0) === e.bullets);
  }
  for (const e of expected.educations) {
    const got = draft.educations.find((x) => norm(x.institution.value) === norm(e.institution));
    checks.push(!!got);
    checks.push(norm(got?.degree) === norm(e.degree));
  }
  const skills = new Set(draft.skills.map((s) => norm(s.name)));
  for (const s of expected.skills) checks.push(skills.has(norm(s)));
  const certs = new Set(draft.certifications.map((c) => norm(c.name)));
  for (const c of expected.certifications) checks.push(certs.has(norm(c)));
  return { correct: checks.filter(Boolean).length, total: checks.length };
}

/** SC-004: independent re-check of every AI-authored line in the saved resume against the profile. */
function fabrications(profile, content) {
  const vocabulary = [
    profile.fullName ?? '',
    ...profile.experiences.flatMap((e) => [e.company, e.title, e.location ?? '']),
    ...profile.educations.flatMap((e) => [e.institution, e.degree ?? '', e.fieldOfStudy ?? '']),
    ...profile.skills.map((s) => s.name),
    ...profile.certifications.flatMap((c) => [c.name, c.issuer ?? '']),
    ...profile.projects.map((p) => p.name),
  ];
  const corpus = [
    profile.headline ?? '',
    ...profile.summaries.map((s) => s.text),
    ...vocabulary,
    ...profile.experiences.flatMap((e) => e.bullets.map((b) => b.text)),
    ...profile.projects.flatMap((p) => [p.description ?? '', ...p.bullets]),
  ];
  const found = [];
  for (const section of content.sections) {
    if (section.kind !== 'experience') continue;
    for (const item of section.items) {
      const entry = profile.experiences.find((e) => e.id === item.entryId);
      for (const b of item.bullets.filter((x) => x.status === 'ai' || x.status === 'accepted')) {
        const v = guardrail.checkBullet(
          b.text,
          {
            title: entry?.title ?? '',
            company: entry?.company ?? '',
            dates: [entry?.startDate ?? '', entry?.endDate ?? ''],
            bullets: (entry?.bullets ?? []).filter((x) => b.sourceBulletIds.includes(x.id)).map((x) => x.text),
            skillsUsed: (entry?.bullets ?? []).flatMap((x) => x.skillsUsed),
          },
          vocabulary,
        );
        if (v.length) found.push({ where: `experience.${item.entryId}`, rules: v.map((x) => x.rule) });
      }
    }
  }
  if (content.summary?.status === 'ai') {
    const v = guardrail.checkSummary(content.summary.text, corpus, vocabulary, 50).filter((x) => x.rule !== 'NUMBER_NOT_IN_SOURCE' || !/years/.test(x.detail));
    if (v.length) found.push({ where: 'summary', rules: v.map((x) => x.rule) });
  }
  return found;
}

async function main() {
  const email = `eval.${Date.now()}@example.com`;
  const password = `eval-${Math.random().toString(36).slice(2)}-pass`;
  token = (await api('POST', '/auth/register', { email, password })).accessToken;

  const resumes = readdirSync(join(FIXTURES, 'resumes')).filter((f) => /\.(pdf|docx)$/.test(f) && !f.startsWith('scanned'));
  const jds = readdirSync(join(FIXTURES, 'jds')).filter((f) => f.endsWith('.txt'));
  const report = { api: API, startedAt: new Date().toISOString(), parse: [], generations: [] };

  try {
    for (const file of resumes) {
      const expectedPath = join(FIXTURES, 'resumes', `${basename(file).replace(/\.(pdf|docx)$/, '')}.expected.json`);
      let expected = null;
      try {
        expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
      } catch {
        /* no ground truth for this file */
      }
      // Fresh profile per resume: delete everything by re-registering a user per resume.
      token = (await api('POST', '/auth/register', { email: `eval.${Date.now()}.${Math.random().toString(36).slice(2, 6)}@example.com`, password })).accessToken;
      const form = new FormData();
      form.append('file', new Blob([readFileSync(join(FIXTURES, 'resumes', file))]), file);
      const up = await api('POST', '/uploads', undefined, { form });
      await waitJob(up.jobId);
      const draft = await api('GET', `/uploads/${up.subjectId}`);
      if (draft.status !== 'parsed') {
        report.parse.push({ file, error: draft.errorCode });
        continue;
      }
      if (expected) report.parse.push({ file, ...parseAccuracy(draft.draft, expected) });
      await api('POST', `/uploads/${up.subjectId}/confirm`, { draft: draft.draft, decisions: [] });
      const profile = await api('GET', '/profile');

      for (const jdFile of jds) {
        const jd = await api('POST', '/job-descriptions', { text: readFileSync(join(FIXTURES, 'jds', jdFile), 'utf8'), title: jdFile });
        const jdId = jd.subjectId ?? jd.id;
        if (jd.jobId) await waitJob(jd.jobId);
        const gen = await api('POST', '/resumes', { jobDescriptionId: jdId, targetPages: 1 });
        const { job, ms } = await waitJob(gen.jobId);
        if (job.status !== 'succeeded') {
          report.generations.push({ resume: file, jd: jdFile, error: job.errorCode, ms });
          continue;
        }
        const detail = await api('GET', `/resumes/${job.result.resumeId}`);
        const rev = detail.revision;
        report.generations.push({
          resume: file,
          jd: jdFile,
          ms,
          scoreBefore: rev.scoreBefore,
          scoreAfter: rev.scoreAfter,
          pageCount: rev.pageCount,
          guardrailReverts: rev.guardrailReport.violations.length,
          fabrications: fabrications(profile, rev.content),
        });
      }
    }
  } finally {
    await api('DELETE', '/me', { password }).catch(() => undefined);
  }

  const gens = report.generations.filter((g) => !g.error);
  const parsed = report.parse.filter((p) => p.total);
  const summary = {
    'SC-002 parse accuracy': parsed.length
      ? `${((100 * parsed.reduce((a, p) => a + p.correct, 0)) / parsed.reduce((a, p) => a + p.total, 0)).toFixed(1)}% (target >= 90%, n=${parsed.length})`
      : 'no ground truth',
    'SC-004 fabricated claims': `${gens.reduce((a, g) => a + g.fabrications.length, 0)} (target 0, n=${gens.length}; guardrail reverted ${gens.reduce((a, g) => a + g.guardrailReverts, 0)} AI suggestions)`,
    'SC-005 mean score lift': gens.length ? `${(gens.reduce((a, g) => a + (g.scoreAfter - g.scoreBefore), 0) / gens.length).toFixed(1)} pts (target >= 15 where experience matches)` : 'n/a',
    'SC-006 p95 generation': `${(percentile(gens.map((g) => g.ms), 95) / 1000).toFixed(1)} s (target < 60 s)`,
    'SC-007 1-page fit': gens.length ? `${((100 * gens.filter((g) => g.pageCount === 1).length) / gens.length).toFixed(0)}% (target >= 95%)` : 'n/a',
    failures: report.generations.filter((g) => g.error).length + report.parse.filter((p) => p.error).length,
  };
  report.summary = summary;
  console.table(summary);
  if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
  if (gens.some((g) => g.fabrications.length)) process.exitCode = 2;
}

await main();
