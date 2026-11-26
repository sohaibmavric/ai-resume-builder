import type { ResumeContent } from '../../../src/ai/schemas/resume-content.schema.js';

const bullet = (id: string, text: string) => ({
  id,
  text,
  original: text,
  sourceBulletIds: [id],
  status: 'original' as const,
  keywordsUsed: [],
  locked: false,
});

/** A realistic, accent-containing resume used by the ATS round-trip suite and renderer tests. */
export const SAMPLE_CONTENT: ResumeContent = {
  header: {
    fullName: 'José Ramírez-Łukasz',
    headline: 'Senior Backend Engineer',
    email: 'jose.ramirez@example.com',
    phone: '+1 415 555 0134',
    location: 'San Francisco, CA',
    links: [
      { label: 'LinkedIn', url: 'https://linkedin.com/in/joseramirez' },
      { label: 'GitHub', url: 'https://github.com/jramirez' },
    ],
  },
  summary: {
    text: 'Backend engineer with 8 years building high-throughput APIs in TypeScript, Go and Python; cut latency and cloud cost while mentoring engineers.',
    original: 'Backend engineer with 8 years building APIs.',
    sourceRefs: [{ type: 'summary', id: 's1' }],
    status: 'ai',
    locked: false,
  },
  sections: [
    {
      kind: 'experience',
      key: 'experience',
      title: 'Experience',
      locked: false,
      items: [
        {
          entryId: 'e1',
          company: 'Acme Cloud',
          title: 'Senior Backend Engineer',
          location: 'San Francisco, CA',
          startDate: '2021-03-01',
          endDate: null,
          isCurrent: true,
          datePrecision: 'month',
          condensed: false,
          bullets: [
            bullet(
              'b1',
              'Cut API p95 latency by 40% by introducing Redis caching for hot read paths serving 2M requests per day',
            ),
            bullet(
              'b2',
              'Led migration of 12 services from EC2 to Kubernetes, reducing monthly infrastructure cost by $18K',
            ),
            bullet(
              'b3',
              'Mentored 4 engineers through design reviews and pairing; two were promoted within a year',
            ),
          ],
        },
        {
          entryId: 'e2',
          company: 'Brightwave',
          title: 'Backend Engineer',
          location: 'Remote',
          startDate: '2017-06-01',
          endDate: '2021-02-01',
          isCurrent: false,
          datePrecision: 'month',
          condensed: false,
          bullets: [
            bullet(
              'b4',
              'Built an event-driven billing pipeline in Go processing 5M events per day with exactly-once semantics',
            ),
            bullet(
              'b5',
              'Designed PostgreSQL schemas and indexes that cut reporting query time from 30s to 2s',
            ),
          ],
        },
      ],
    },
    {
      kind: 'skills',
      key: 'skills',
      title: 'Skills',
      locked: false,
      groups: [
        {
          label: 'Languages',
          skills: [
            { id: 'k1', name: 'TypeScript' },
            { id: 'k2', name: 'Go' },
            { id: 'k3', name: 'Python' },
            { id: 'k4', name: 'SQL' },
          ],
        },
        {
          label: 'Tools',
          skills: [
            { id: 'k5', name: 'PostgreSQL' },
            { id: 'k6', name: 'Redis' },
            { id: 'k7', name: 'Kubernetes' },
            { id: 'k8', name: 'AWS' },
          ],
        },
      ],
    },
    {
      kind: 'projects',
      key: 'projects',
      title: 'Projects',
      locked: false,
      items: [
        {
          entryId: 'p1',
          name: 'OpenTrace',
          role: 'Creator',
          url: 'https://github.com/jramirez/opentrace',
          bullets: [
            bullet('pb1', '1.2K GitHub stars; adopted by 30+ companies'),
          ],
        },
      ],
    },
    {
      kind: 'lines',
      key: 'education',
      title: 'Education',
      locked: false,
      items: [
        {
          entryId: 'ed1',
          heading: 'BSc, Computer Science',
          subheading: 'University of California, Berkeley',
          date: '2017',
          lines: [],
        },
      ],
    },
    {
      kind: 'lines',
      key: 'certifications',
      title: 'Certifications',
      locked: false,
      items: [
        {
          entryId: 'c1',
          heading: 'AWS Certified Solutions Architect – Associate',
          subheading: 'Amazon Web Services',
          date: 'Mar 2022',
          lines: [],
        },
      ],
    },
  ],
  omitted: [],
};

/** Every string an ATS must recover, in reading order. */
export const EXPECTED_IN_ORDER = [
  'José Ramírez-Łukasz',
  'Senior Backend Engineer',
  'jose.ramirez@example.com',
  '+1 415 555 0134',
  'San Francisco, CA',
  'linkedin.com/in/joseramirez',
  'Summary',
  'Backend engineer with 8 years',
  'Experience',
  'Senior Backend Engineer',
  'Acme Cloud',
  'Mar 2021 – Present',
  'Cut API p95 latency by 40%',
  'Led migration of 12 services',
  'Mentored 4 engineers',
  'Backend Engineer',
  'Brightwave',
  'Jun 2017 – Feb 2021',
  'event-driven billing pipeline',
  'from 30s to 2s',
  'Skills',
  'TypeScript, Go, Python, SQL',
  'Projects',
  'OpenTrace',
  'Education',
  'University of California, Berkeley',
  'Certifications',
  'AWS Certified Solutions Architect',
];
