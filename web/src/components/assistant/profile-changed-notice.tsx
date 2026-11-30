import type { ResumeSummary } from '@/lib/api/resume-types';

/**
 * True when the live profile is newer than the newest resume generated for this job. Resumes are snapshots, so
 * such a resume lacks the changes (assistant approvals and Profile-page edits alike). False when no resume exists
 * (the generate CTA covers that) or while either value is still loading.
 */
export function profileChangedSinceResume(
  profileVersion: number | undefined,
  resumes: Pick<ResumeSummary, 'createdAt' | 'profileVersion' | 'jobDescription'>[] | undefined,
  jobDescriptionId: string,
): boolean {
  if (profileVersion === undefined || !resumes) return false;
  const forJob = resumes.filter((r) => r.jobDescription.id === jobDescriptionId);
  if (!forJob.length) return false;
  const newest = forJob.reduce((a, b) => (Date.parse(b.createdAt) > Date.parse(a.createdAt) ? b : a));
  return newest.profileVersion !== null && profileVersion > newest.profileVersion;
}

export function ProfileChangedNotice({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
      Your profile changed since your last resume for this job. Generate a new one to include the changes.
    </p>
  );
}
