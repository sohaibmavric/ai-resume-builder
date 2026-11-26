'use client';

import { ContactForm } from '@/components/profile/contact-form';
import { ImportDropzone } from '@/components/profile/import-dropzone';
import { SECTIONS } from '@/components/profile/section-config';
import { SectionEditor } from '@/components/profile/section-editor';
import { errorMessage } from '@/lib/api/errors';
import { useProfile } from '@/lib/api/profile-hooks';

const MISSING_LABELS: Record<string, string> = {
  fullName: 'your name',
  email: 'a contact email',
  headlineOrSummary: 'a headline or summary',
  experience: 'at least one role',
  experienceBullets: 'achievements for a role',
  education: 'education',
  skills: 'at least 5 skills',
};

export default function ProfilePage() {
  const { data: profile, isLoading, error } = useProfile();

  if (isLoading) return <p role="status">Loading your profile…</p>;
  if (error || !profile)
    return (
      <p role="alert" className="text-red-600">
        {errorMessage(error)}
      </p>
    );

  const { score, missing } = profile.completeness;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Master profile</h1>
          <p className="mt-1 text-sm text-slate-500">Everything here is the source of truth for every tailored resume.</p>
        </div>
        <div className="w-full max-w-xs">
          <div className="flex justify-between text-sm">
            <span className="font-medium">Profile strength</span>
            <span>{score}%</span>
          </div>
          <div
            className="mt-1 h-2 rounded-full bg-slate-200"
            role="progressbar"
            aria-valuenow={score}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Profile strength"
          >
            <div className="h-2 rounded-full bg-indigo-600 transition-all" style={{ width: `${score}%` }} />
          </div>
          {missing.length ? (
            <p className="mt-1 text-xs text-slate-500">Add {missing.map((m) => MISSING_LABELS[m] ?? m).join(', ')}.</p>
          ) : null}
        </div>
      </div>

      <ImportDropzone />
      <ContactForm profile={profile} />
      <SectionEditor def={SECTIONS.summaries} entries={profile.summaries} />
      <SectionEditor def={SECTIONS.experiences} entries={profile.experiences} />
      <SectionEditor def={SECTIONS.educations} entries={profile.educations} />
      <SectionEditor def={SECTIONS.skills} entries={profile.skills} />
      <SectionEditor def={SECTIONS.certifications} entries={profile.certifications} />
      <SectionEditor def={SECTIONS.projects} entries={profile.projects} />
      <SectionEditor def={SECTIONS.items} entries={profile.items} />
    </div>
  );
}
