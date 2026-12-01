'use client';

import Link from 'next/link';
import { useProfile } from '@/lib/api/profile-hooks';
import { useJobDescriptions, useResumes } from '@/lib/api/resume-hooks';
import { useAuth } from '@/lib/auth/auth-context';

const MISSING_LABELS: Record<string, string> = {
  fullName: 'your name',
  email: 'a contact email',
  headlineOrSummary: 'a headline or summary',
  experience: 'at least one role',
  experienceBullets: 'achievements for a role',
  education: 'education',
  skills: 'at least 5 skills',
};

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const profile = useProfile();
  const resumes = useResumes();
  const jobs = useJobDescriptions();

  const completeness = profile.data?.completeness;
  const applied = resumes.data?.filter((r) => r.applicationStatus !== 'draft').length ?? 0;
  const interviewing = resumes.data?.filter((r) => r.applicationStatus === 'interviewing' || r.applicationStatus === 'offer').length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">Signed in as {user?.email}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card title="Profile strength" action={<Link href="/profile" className="text-sm text-indigo-600 hover:underline">Edit</Link>}>
          {completeness ? (
            <>
              <p className="text-3xl font-semibold">{completeness.score}%</p>
              <div className="mt-2 h-2 rounded-full bg-slate-200" role="progressbar" aria-valuenow={completeness.score} aria-valuemin={0} aria-valuemax={100} aria-label="Profile strength">
                <div className="h-2 rounded-full bg-indigo-600" style={{ width: `${completeness.score}%` }} />
              </div>
              {completeness.missing.length ? (
                <p className="mt-2 text-xs text-slate-500">Add {completeness.missing.map((m) => MISSING_LABELS[m] ?? m).join(', ')}.</p>
              ) : (
                <p className="mt-2 text-xs text-emerald-700">Ready for tailoring.</p>
              )}
            </>
          ) : (
            <p role="status" className="text-sm text-slate-500">Loading…</p>
          )}
        </Card>
        <Card title="Applications">
          <p className="text-3xl font-semibold">{applied}</p>
          <p className="mt-1 text-xs text-slate-500">{interviewing} interviewing or offer</p>
        </Card>
        <Card title="Tailored resumes" action={<Link href="/resumes" className="text-sm text-indigo-600 hover:underline">All</Link>}>
          <p className="text-3xl font-semibold">{resumes.data?.length ?? '–'}</p>
          <p className="mt-1 text-xs text-slate-500">across {jobs.data?.length ?? 0} job{jobs.data?.length === 1 ? '' : 's'}</p>
        </Card>
      </div>

      {completeness && completeness.score < 60 ? (
        <Card title="Start here">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            <li>
              <Link href="/profile" className="text-indigo-600 hover:underline">Import your current resume</Link> or fill in your profile.
            </li>
            <li>
              <Link href="/jobs" className="text-indigo-600 hover:underline">Paste a job description</Link> to see your match and gaps.
            </li>
            <li>Generate a tailored, ATS-friendly PDF from the job page.</li>
          </ol>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Recent resumes" action={<Link href="/jobs" className="text-sm text-indigo-600 hover:underline">New</Link>}>
          {resumes.data && resumes.data.length ? (
            <ul className="divide-y divide-slate-100">
              {resumes.data.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <Link href={`/resumes/${r.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-slate-50">
                    <span className="font-medium">{r.name}</span>
                    <span className="flex items-center gap-2">
                      {r.scoreAfter !== null ? <span className="text-emerald-700">{r.scoreAfter}%</span> : null}
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs capitalize">{r.applicationStatus}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No resumes yet.</p>
          )}
        </Card>
        <Card title="Recent jobs" action={<Link href="/jobs" className="text-sm text-indigo-600 hover:underline">All</Link>}>
          {jobs.data && jobs.data.length ? (
            <ul className="divide-y divide-slate-100">
              {jobs.data.slice(0, 5).map((j) => (
                <li key={j.id}>
                  <Link href={`/jobs/${j.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-slate-50">
                    <span>
                      <span className="font-medium">{j.title ?? j.roleTitle ?? 'Untitled role'}</span>
                      {j.company ? <span className="text-slate-500"> · {j.company}</span> : null}
                    </span>
                    <span className="text-slate-500">{j.matchScore !== null ? `${j.matchScore}% match` : j.analysisStatus}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No jobs yet.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
