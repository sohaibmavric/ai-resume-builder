import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jdAnalysisSchema } from '../schemas/jd-analysis.schema.js';
import { fakeAnalyzeJd } from './jd-analyzer.fake.js';

const jd = (name: string) =>
  readFileSync(
    join(
      import.meta.dirname,
      '..',
      '..',
      '..',
      'test',
      'fixtures',
      'jds',
      name,
    ),
    'utf8',
  );

describe('fakeAnalyzeJd', () => {
  const analysis = jdAnalysisSchema.parse(
    fakeAnalyzeJd(
      `Title: Senior Backend Engineer\nCompany: PayCo\n\n${jd('backend-engineer.txt')}`,
    ),
  );
  const byTerm = Object.fromEntries(analysis.keywords.map((k) => [k.term, k]));

  it('extracts role title and seniority', () => {
    expect(analysis.roleTitle).toBe('Senior Backend Engineer');
    expect(analysis.seniority).toBe('senior');
  });

  it('assigns importance from the section a keyword appears in (highest wins)', () => {
    expect(byTerm.TypeScript?.importance).toBe('required');
    expect(byTerm.PostgreSQL?.importance).toBe('required');
    expect(byTerm.Kubernetes).toMatchObject({
      importance: 'required',
      category: 'tool',
      synonyms: ['K8s'],
    });
    expect(byTerm.Kafka?.importance).toBe('preferred');
    expect(byTerm.GraphQL?.importance).toBe('preferred');
    expect(byTerm.Terraform?.importance).toBe('preferred');
    expect(byTerm.Mentoring?.category).toBe('soft_skill');
  });

  it('collects responsibilities', () => {
    expect(analysis.responsibilities[0]).toBe(
      'Design scalable APIs and services in TypeScript and Node.js',
    );
    expect(analysis.responsibilities).toHaveLength(5);
  });

  it('finds certifications', () => {
    const adversarial = fakeAnalyzeJd(jd('adversarial-missing-skills.txt'));
    expect(
      adversarial.keywords.find((k) => k.category === 'certification')?.term,
    ).toBe('AWS Certified Machine Learning Specialty');
    expect(adversarial.seniority).toBe('lead');
  });
});
