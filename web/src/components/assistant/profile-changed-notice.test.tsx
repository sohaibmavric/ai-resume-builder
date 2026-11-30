import { render, screen } from '@testing-library/react';
import { profileChangedSinceResume, ProfileChangedNotice } from './profile-changed-notice';

const resume = (jobId: string, createdAt: string, profileVersion: number | null) => ({
  createdAt,
  profileVersion,
  jobDescription: { id: jobId, title: null, company: null },
});

describe('profileChangedSinceResume', () => {
  const resumes = [
    resume('j1', '2026-01-01T10:00:00Z', 2),
    resume('j1', '2026-01-02T10:00:00Z', 5),
    resume('j2', '2026-02-01T00:00:00Z', 1),
  ];

  it('is true when the profile is newer than the newest resume of this job', () => {
    expect(profileChangedSinceResume(6, resumes, 'j1')).toBe(true);
  });
  it('compares against the newest resume, not an older one', () => {
    expect(profileChangedSinceResume(5, resumes, 'j1')).toBe(false);
  });
  it('is false without a resume for the job', () => {
    expect(profileChangedSinceResume(9, resumes, 'j3')).toBe(false);
  });
  it('is false while the profile or resumes are loading', () => {
    expect(profileChangedSinceResume(undefined, resumes, 'j1')).toBe(false);
    expect(profileChangedSinceResume(9, undefined, 'j1')).toBe(false);
  });
  it('is false when the resume has no recorded profile version', () => {
    expect(profileChangedSinceResume(9, [resume('j1', '2026-01-01T00:00:00Z', null)], 'j1')).toBe(false);
  });
});

describe('ProfileChangedNotice', () => {
  it('renders an accessible status only when shown', () => {
    const { rerender } = render(<ProfileChangedNotice show={false} />);
    expect(screen.queryByRole('status')).toBeNull();
    rerender(<ProfileChangedNotice show />);
    expect(screen.getByRole('status')).toHaveTextContent('Your profile changed since your last resume for this job.');
  });
});
