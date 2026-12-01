import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  DesignSettings,
  ResumeContent,
} from '../ai/schemas/resume-content.schema.js';
import { normalizeText } from '../matching/normalizer.js';
import { ResumeRevision, TailoredResume } from './entities.js';

export interface RevisionRef {
  id: string;
  resumeId: string;
  resumeName: string;
  revisionNumber: number;
  scoreAfter: number;
  templateId: string;
  createdAt: Date;
}

export interface SectionDiff {
  key: string;
  title: string;
  onlyInA: string[];
  onlyInB: string[];
  unchanged: number;
}

export interface RevisionComparison {
  a: RevisionRef;
  b: RevisionRef;
  scoreDelta: number;
  summary: { a: string | null; b: string | null; changed: boolean };
  sections: SectionDiff[];
  design: Array<{ field: keyof DesignSettings; a: unknown; b: unknown }>;
  keywords: { onlyInA: string[]; onlyInB: string[] };
}

/** Lines that represent a section's content, for a text-level diff. */
function sectionLines(
  content: ResumeContent,
): Map<string, { title: string; lines: string[] }> {
  const map = new Map<string, { title: string; lines: string[] }>();
  for (const s of content.sections) {
    const lines =
      s.kind === 'experience'
        ? s.items.flatMap((i) => [
            `${i.title} · ${i.company}`,
            ...(i.condensed ? [] : i.bullets.map((b) => b.text)),
          ])
        : s.kind === 'projects'
          ? s.items.flatMap((i) => [i.name, ...i.bullets.map((b) => b.text)])
          : s.kind === 'skills'
            ? s.groups.flatMap((g) => g.skills.map((k) => k.name))
            : s.items.flatMap((i) => [
                [i.heading, i.subheading].filter(Boolean).join(', '),
                ...i.lines,
              ]);
    map.set(s.key, { title: s.title, lines });
  }
  return map;
}

/** Compares two revisions the user owns, from the same or different tailored resumes (FR-071). */
@Injectable()
export class CompareService {
  constructor(private readonly dataSource: DataSource) {}

  async compare(
    userId: string,
    aId: string,
    bId: string,
  ): Promise<RevisionComparison> {
    const [a, b] = await Promise.all([
      this.load(userId, aId),
      this.load(userId, bId),
    ]);
    const aLines = sectionLines(a.revision.content);
    const bLines = sectionLines(b.revision.content);
    const keys = [...new Set([...aLines.keys(), ...bLines.keys()])];

    const sections: SectionDiff[] = keys.map((key) => {
      const la = aLines.get(key)?.lines ?? [];
      const lb = bLines.get(key)?.lines ?? [];
      const na = new Set(la.map(normalizeText));
      const nb = new Set(lb.map(normalizeText));
      return {
        key,
        title: aLines.get(key)?.title ?? bLines.get(key)?.title ?? key,
        onlyInA: la.filter((l) => !nb.has(normalizeText(l))),
        onlyInB: lb.filter((l) => !na.has(normalizeText(l))),
        unchanged: la.filter((l) => nb.has(normalizeText(l))).length,
      };
    });

    const designFields = Object.keys(a.revision.design) as Array<
      keyof DesignSettings
    >;
    const design = designFields
      .filter(
        (f) =>
          JSON.stringify(a.revision.design[f]) !==
          JSON.stringify(b.revision.design[f]),
      )
      .map((field) => ({
        field,
        a: a.revision.design[field],
        b: b.revision.design[field],
      }));

    const ka = new Set(a.revision.keywordReport.matched.map((m) => m.term));
    const kb = new Set(b.revision.keywordReport.matched.map((m) => m.term));
    const sa = a.revision.content.summary?.text ?? null;
    const sb = b.revision.content.summary?.text ?? null;

    return {
      a: this.ref(a.resume, a.revision),
      b: this.ref(b.resume, b.revision),
      scoreDelta: b.revision.scoreAfter - a.revision.scoreAfter,
      summary: {
        a: sa,
        b: sb,
        changed: normalizeText(sa ?? '') !== normalizeText(sb ?? ''),
      },
      sections,
      design,
      keywords: {
        onlyInA: [...ka].filter((k) => !kb.has(k)),
        onlyInB: [...kb].filter((k) => !ka.has(k)),
      },
    };
  }

  /** Ownership via the parent resume: a foreign revision id is simply "not found". */
  private async load(
    userId: string,
    revisionId: string,
  ): Promise<{ resume: TailoredResume; revision: ResumeRevision }> {
    const revision = await this.dataSource
      .getRepository(ResumeRevision)
      .findOneBy({ id: revisionId });
    const resume = revision
      ? await this.dataSource
          .getRepository(TailoredResume)
          .findOneBy({ id: revision.tailoredResumeId, userId })
      : null;
    if (!revision || !resume) throw new NotFoundException('Revision not found');
    return { resume, revision };
  }

  private ref(resume: TailoredResume, revision: ResumeRevision): RevisionRef {
    return {
      id: revision.id,
      resumeId: resume.id,
      resumeName: resume.name,
      revisionNumber: revision.revisionNumber,
      scoreAfter: revision.scoreAfter,
      templateId: revision.design.templateId,
      createdAt: revision.createdAt,
    };
  }
}
