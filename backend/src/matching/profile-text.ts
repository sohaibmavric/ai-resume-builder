import type { ProfileAggregate } from '../profile/profile.view.js';
import type { CorpusSections } from './match-score.service.js';

/** The whole master profile as searchable text, by placement (the "before" corpus). */
export function profileCorpus(a: ProfileAggregate): CorpusSections {
  return {
    summary: [a.profile.headline, ...a.summaries.map((s) => s.text)]
      .filter(Boolean)
      .join('\n'),
    skills: [
      ...a.skills.map((s) => s.name),
      ...a.projects.flatMap((p) => p.skillsUsed),
    ].join('\n'),
    experience: [
      ...a.experiences.flatMap((e) => [
        e.title,
        e.company,
        e.description ?? '',
        ...e.bullets.flatMap((b) => [b.text, ...b.skillsUsed]),
      ]),
      ...a.projects.flatMap((p) => [p.name, p.description ?? '', ...p.bullets]),
    ].join('\n'),
    education: a.educations
      .flatMap((e) => [
        e.degree ?? '',
        e.fieldOfStudy ?? '',
        e.institution,
        ...e.details,
      ])
      .join('\n'),
    other: [
      ...a.certifications.flatMap((c) => [c.name, c.issuer ?? '']),
      ...a.items.flatMap((i) => [
        i.title,
        i.subtitle ?? '',
        i.description ?? '',
        ...i.bullets,
      ]),
    ].join('\n'),
  };
}
