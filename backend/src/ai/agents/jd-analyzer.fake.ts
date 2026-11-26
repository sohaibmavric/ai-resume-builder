import { containsTerm, prepareCorpus } from '../../matching/normalizer.js';
import { SKILLS_LEXICON } from '../../matching/skills-lexicon.js';
import type {
  JdAnalysis,
  JdKeyword,
  KeywordCategory,
  KeywordImportance,
} from '../schemas/jd-analysis.schema.js';

/** Display names for canonical lexicon terms (ATS-friendly capitalization). */
const DISPLAY: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  postgresql: 'PostgreSQL',
  mysql: 'MySQL',
  mongodb: 'MongoDB',
  graphql: 'GraphQL',
  rest: 'REST APIs',
  sql: 'SQL',
  node: 'Node.js',
  nextjs: 'Next.js',
  nestjs: 'NestJS',
  'amazon web services': 'AWS',
  'google cloud': 'GCP',
  'microsoft azure': 'Azure',
  'continuous integration': 'CI/CD',
  'github actions': 'GitHub Actions',
  grpc: 'gRPC',
  etl: 'ETL',
  'c++': 'C++',
  'c#': 'C#',
  '.net': '.NET',
  html: 'HTML',
  css: 'CSS',
  jwt: 'JWT',
  oauth: 'OAuth',
  'software as a service': 'SaaS',
  b2b: 'B2B',
  b2c: 'B2C',
  gdpr: 'GDPR',
  hipaa: 'HIPAA',
  pci: 'PCI',
  'large language models': 'LLMs',
  'artificial intelligence': 'AI',
  'natural language processing': 'NLP',
  'machine learning': 'Machine Learning',
  'test driven development': 'TDD',
  'object oriented programming': 'OOP',
  'ab testing': 'A/B Testing',
  'a/b testing': 'A/B Testing',
  ec2: 'EC2',
  s3: 'S3',
  'power bi': 'Power BI',
  'scikit learn': 'scikit-learn',
  openai: 'OpenAI',
  typeorm: 'TypeORM',
  dbt: 'dbt',
};

const SYNONYMS_FOR: Record<string, string[]> = {
  kubernetes: ['K8s'],
  javascript: ['JS'],
  typescript: ['TS'],
  postgresql: ['Postgres'],
  'amazon web services': ['Amazon Web Services'],
  'continuous integration': ['continuous delivery', 'CI', 'CD'],
};

const CATEGORY_MAP: Record<string, KeywordCategory> = {
  hard_skill: 'hard_skill',
  tool: 'tool',
  soft_skill: 'soft_skill',
  domain: 'domain',
  certification: 'certification',
};

const RANK: Record<KeywordImportance, number> = {
  required: 3,
  preferred: 2,
  mentioned: 1,
};

function display(term: string): string {
  return DISPLAY[term] ?? term.replace(/\b\w/g, (c) => c.toUpperCase());
}

function seniorityOf(title: string): JdAnalysis['seniority'] {
  const t = title.toLowerCase();
  if (/\bintern/.test(t)) return 'intern';
  if (/\b(junior|entry|graduate|associate)\b/.test(t)) return 'entry';
  if (/\b(director|head of)\b/.test(t)) return 'director';
  if (/\b(vp|vice president|chief|cto|ceo)\b/.test(t)) return 'executive';
  if (/\bmanager\b/.test(t)) return 'manager';
  if (/\b(staff|principal|lead)\b/.test(t)) return 'lead';
  if (/\b(senior|sr\.?)\b/.test(t)) return 'senior';
  return 'mid';
}

/**
 * Offline JD analyzer (AI_FAKE=true): lexicon lookup with importance from the section a term appears in.
 * Input format (built by the handler): "Title: …\nCompany: …\n\n<job description text>".
 */
export function fakeAnalyzeJd(input: string): JdAnalysis {
  const lines = input.split('\n').map((l) => l.trim());
  const titleLine = lines
    .find((l) => l.startsWith('Title: '))
    ?.slice(7)
    .trim();
  const body = lines.filter((l) => !/^(Title|Company): /.test(l));
  const roleTitle = titleLine || body.find(Boolean) || 'Untitled role';

  let importance: KeywordImportance = 'mentioned';
  let inResponsibilities = false;
  const responsibilities: string[] = [];
  const found = new Map<string, JdKeyword>();

  for (const line of body) {
    if (!line) continue;
    const heading = line.replace(/[:：]$/, '').toLowerCase();
    if (
      /(requirement|qualification|must have|what you('|’)ll need|you have|about you)/.test(
        heading,
      ) &&
      line.length < 60
    ) {
      importance = 'required';
      inResponsibilities = false;
      continue;
    }
    if (
      /(nice to have|preferred|bonus|plus|good to have)/.test(heading) &&
      line.length < 60
    ) {
      importance = 'preferred';
      inResponsibilities = false;
      continue;
    }
    if (
      /(responsibilit|what you('|’)ll do|the role|you will)/.test(heading) &&
      line.length < 60
    ) {
      importance = 'mentioned';
      inResponsibilities = true;
      continue;
    }
    if (
      inResponsibilities &&
      /^\s*[-•*●▪]/.test(line) &&
      responsibilities.length < 10
    ) {
      responsibilities.push(line.replace(/^\s*[-•*●▪]\s*/, '').slice(0, 300));
    }
    const corpus = prepareCorpus(line);
    for (const { term, category } of SKILLS_LEXICON) {
      if (!containsTerm(corpus, term)) continue;
      const existing = found.get(term);
      if (existing && RANK[existing.importance] >= RANK[importance]) continue;
      found.set(term, {
        term: display(term),
        category: CATEGORY_MAP[category] ?? 'hard_skill',
        importance,
        synonyms: SYNONYMS_FOR[term] ?? [],
      });
    }
    for (const cert of line.match(
      /\b(AWS Certified [A-Z][\w ]+?(?=[,.;)]|$)|PMP|CISSP|CKA|CPA)\b/g,
    ) ?? []) {
      found.set(cert.toLowerCase(), {
        term: cert.trim(),
        category: 'certification',
        importance,
        synonyms: [],
      });
    }
  }

  const firstParagraph = body.filter(Boolean).slice(0, 3).join(' ');
  return {
    roleTitle: roleTitle.slice(0, 160),
    seniority: seniorityOf(roleTitle),
    keywords: [...found.values()].slice(0, 80),
    responsibilities,
    summary: firstParagraph.slice(0, 300),
  };
}
