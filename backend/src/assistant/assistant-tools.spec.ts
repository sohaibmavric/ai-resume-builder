import { beforeEach, describe, expect, it } from 'vitest';
import { FabricationGuardrail } from '../ai/guardrails/fabrication.guardrail.js';
import type { ProfileAggregate } from '../profile/profile.view.js';
import type { ProposalPayload, ProposalType } from './assistant.schemas.js';
import {
  AssistantTools,
  type JobGaps,
  type ToolContext,
} from './assistant-tools.js';

const ROLE = '00000000-0000-4000-8000-000000000001';
const OTHER_ROLE = '00000000-0000-4000-8000-000000000099';
const SKILL_REDIS = '00000000-0000-4000-8000-0000000000a1';

function profile(): ProfileAggregate {
  return {
    profile: {
      id: 'p1',
      userId: 'u1',
      fullName: 'Jordan Rivera',
      headline: null,
      email: null,
      phone: null,
      location: null,
      links: [],
      sectionOrder: [],
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    summaries: [],
    experiences: [
      {
        id: ROLE,
        profileId: 'p1',
        company: 'Acme Cloud',
        title: 'Backend Engineer',
        location: null,
        employmentType: null,
        startDate: '2021-03-01',
        endDate: null,
        datePrecision: 'month',
        isCurrent: true,
        description: null,
        position: 0,
        bullets: [
          {
            id: 'b1',
            experienceId: ROLE,
            text: 'Built REST APIs in TypeScript for the billing team',
            metrics: null,
            skillsUsed: ['TypeScript'],
            position: 0,
          },
        ],
      },
    ],
    educations: [],
    skills: [
      {
        id: SKILL_REDIS,
        profileId: 'p1',
        name: 'Redis',
        normalizedName: 'redis',
        category: 'technical',
        proficiency: null,
        years: null,
        position: 0,
        createdAt: new Date(),
      },
    ],
    certifications: [],
    projects: [],
    items: [],
  } as unknown as ProfileAggregate;
}

const gaps: JobGaps = {
  jobDescriptionId: 'jd1',
  title: 'Senior Backend Engineer',
  company: 'Globex',
  score: 55,
  missing: [
    { term: 'Kafka', importance: 'required', category: 'tool' },
    { term: 'unit testing', importance: 'required', category: 'hard_skill' },
    { term: 'GraphQL', importance: 'preferred', category: 'hard_skill' },
  ],
};

describe('AssistantTools guards', () => {
  const tools = new AssistantTools(new FabricationGuardrail());
  let created: Array<{ type: ProposalType; payload: ProposalPayload }>;
  let declinedRecorded: string[];

  function ctx(overrides: Partial<ToolContext> = {}): ToolContext {
    const base: ToolContext = {
      profile: profile(),
      userMessages: [],
      lastAssistantMessage: null,
      declined: new Set(),
      gaps,
      pending: [],
      attempted: new Set(),
      createProposal: async (type, payload) => {
        created.push({ type, payload });
        base.pending.push({ type, payload });
        return `prop-${created.length}`;
      },
      recordDeclined: async (k) => {
        declinedRecorded.push(k);
      },
      ...overrides,
    };
    return base;
  }

  beforeEach(() => {
    created = [];
    declinedRecorded = [];
  });

  describe('propose_add_skill', () => {
    it('allows a skill the user named', async () => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: ['Add Kafka to my skills please'] }),
        {
          name: 'Kafka',
          category: 'tool',
        },
      );
      expect(result).toEqual({ ok: true, proposalId: 'prop-1' });
      expect(created[0]).toEqual({
        type: 'add_skill',
        payload: { name: 'Kafka', category: 'tool' },
      });
    });

    it('blocks a skill the user never mentioned (no invention)', async () => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: ['Help me match this job'] }),
        {
          name: 'Kafka',
          category: 'tool',
        },
      );
      expect(result).toHaveProperty('blocked');
      expect(created).toHaveLength(0);
    });

    it('blocks "add all missing keywords" (no bulk claims)', async () => {
      const result = await tools.proposeAddSkill(
        ctx({
          userMessages: ['Just add all the missing keywords'],
          lastAssistantMessage: 'Do you have Kafka?',
        }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('evaluates claims per clause: a negation only disqualifies its own clause', async () => {
      const message = "I don't have React but add Kafka";
      const ok = await tools.proposeAddSkill(ctx({ userMessages: [message] }), {
        name: 'Kafka',
        category: 'tool',
      });
      expect(ok).toHaveProperty('ok', true);
      const blocked = await tools.proposeAddSkill(
        ctx({ userMessages: [message] }),
        { name: 'React', category: 'tool' },
      );
      expect(blocked).toHaveProperty('reason', 'not_claimed');
    });

    it.each([
      "I'm learning Kafka",
      "I'm applying to a Kafka job",
      "I've heard of Kafka",
      'I want to learn Kafka',
      "I'm interested in Kafka",
      'I am planning to use Kafka',
    ])('does not count "%s" as a claim', async (message) => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: [message] }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('reason', 'not_claimed');
    });

    it.each(['I used Kafka at Acme', 'I have Kafka experience'])(
      'counts "%s" as a claim',
      async (message) => {
        const result = await tools.proposeAddSkill(
          ctx({ userMessages: [message] }),
          { name: 'Kafka', category: 'tool' },
        );
        expect(result).toHaveProperty('ok', true);
      },
    );

    it('treats an explicit add command for the named skill as a claim', async () => {
      const result = await tools.proposeAddSkill(
        ctx({
          userMessages: ["please don't forget to add Kafka to my skills"],
        }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('ok', true);
    });

    it.each([
      'Should I add Kafka?',
      'Do I need to add Kafka to be competitive?',
      'add Kafka? no wait',
      'add Kafka, actually no',
      'my coworker knows Kafka, add that?',
      'my coworker knows Kafka',
      'I wish I had Kafka',
      'if I learned Kafka I would add it',
      'Add value to the business. Drop Kafka consumers.',
      'Kafka',
    ])(
      'blocks Kafka for a question, hypothetical, third-person or retracted mention: %s',
      async (message) => {
        const result = await tools.proposeAddSkill(
          ctx({ userMessages: [message] }),
          { name: 'Kafka', category: 'tool' },
        );
        expect(result).toHaveProperty('blocked');
        expect(created).toHaveLength(0);
      },
    );

    it.each([
      'add Kafka',
      'please add Kafka and Terraform',
      'can you add Kafka to my skills',
      'I used Kafka at Acme',
      'I have Kafka experience',
      "I don't have React but add Kafka",
    ])('still allows Kafka for: %s', async (message) => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: [message] }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('ok', true);
    });

    it.each([
      "don't add Kafka",
      "I don't have Kafka",
      'add all missing keywords',
      'add everything the job needs',
      'Help me match this job',
    ])('still blocks Kafka for: %s', async (message) => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: [message] }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('blocked');
      expect(created).toHaveLength(0);
    });

    it('blocks a skill mentioned only in a negated sentence', async () => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: ["I don't have Kafka experience."] }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('allows a bare "yes" to a question naming exactly one missing keyword', async () => {
      const result = await tools.proposeAddSkill(
        ctx({
          userMessages: ['Yes, we used it at Acme for event streaming'],
          lastAssistantMessage: 'Do you have hands-on Kafka experience?',
        }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('ok', true);
    });

    it('does not let "yes" vouch for a question about several keywords', async () => {
      const result = await tools.proposeAddSkill(
        ctx({
          userMessages: ['yes'],
          lastAssistantMessage: 'Do you have Kafka or GraphQL?',
        }),
        { name: 'Kafka', category: 'tool' },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('does not treat "yes" as a claim of a term the assistant did not ask about', async () => {
      const result = await tools.proposeAddSkill(
        ctx({
          userMessages: ['yes'],
          lastAssistantMessage: 'Do you have Kafka?',
        }),
        { name: 'GraphQL', category: 'technical' },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('blocks a declined keyword even when named later', async () => {
      const c = ctx({
        userMessages: ['Add Kafka'],
        declined: new Set(['kafka']),
      });
      expect(
        await tools.proposeAddSkill(c, { name: 'Kafka', category: 'tool' }),
      ).toHaveProperty('blocked');
    });

    it('blocks a skill already in the profile (synonym-aware)', async () => {
      const result = await tools.proposeAddSkill(
        ctx({ userMessages: ['add redis'] }),
        {
          name: 'redis',
          category: 'technical',
        },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('blocks a duplicate pending proposal', async () => {
      const c = ctx({ userMessages: ['Add Kafka'] });
      expect(
        await tools.proposeAddSkill(c, { name: 'Kafka', category: 'tool' }),
      ).toHaveProperty('ok');
      expect(
        await tools.proposeAddSkill(c, { name: 'kafka', category: 'tool' }),
      ).toHaveProperty('blocked');
    });
  });

  describe('propose_remove_skill', () => {
    it('proposes removing an existing skill by id', async () => {
      const result = await tools.proposeRemoveSkill(
        ctx({ userMessages: ['remove redis'] }),
        { name: 'redis' },
      );
      expect(result).toHaveProperty('ok', true);
      expect(created[0]).toEqual({
        type: 'remove_skill',
        payload: { skillId: SKILL_REDIS, name: 'Redis' },
      });
    });

    it('blocks removing a skill that is not in the profile', async () => {
      expect(
        await tools.proposeRemoveSkill(ctx(), { name: 'jQuery' }),
      ).toHaveProperty('blocked');
    });
  });

  describe('propose_add_bullet', () => {
    const said =
      'At Acme I added Kafka consumers for the billing events, cut processing lag from 10 minutes to 30 seconds';

    it('allows a bullet that rephrases the user’s own words and numbers', async () => {
      const result = await tools.proposeAddBullet(
        ctx({ userMessages: [said] }),
        {
          experienceId: ROLE,
          text: 'Added Kafka consumers for billing events, cutting processing lag from 10 minutes to 30 seconds',
        },
      );
      expect(result).toHaveProperty('ok', true);
      expect(created[0]?.payload).toMatchObject({
        experienceId: ROLE,
        roleLabel: 'Backend Engineer at Acme Cloud',
      });
    });

    it('blocks a number the user did not say', async () => {
      const result = await tools.proposeAddBullet(
        ctx({ userMessages: [said] }),
        {
          experienceId: ROLE,
          text: 'Added Kafka consumers for billing events, cutting processing lag by 95%',
        },
      );
      expect(result).toHaveProperty('blocked');
      expect((result as { blocked: string }).blocked).toMatch(/95/);
    });

    it('blocks a skill the user did not mention', async () => {
      const result = await tools.proposeAddBullet(
        ctx({ userMessages: [said] }),
        {
          experienceId: ROLE,
          text: 'Added Kafka consumers on Kubernetes for billing events',
        },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('blocks a role id the user does not own', async () => {
      const result = await tools.proposeAddBullet(
        ctx({ userMessages: [said] }),
        {
          experienceId: OTHER_ROLE,
          text: 'Added Kafka consumers for billing events',
        },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('blocks a bullet identical to an existing one', async () => {
      const result = await tools.proposeAddBullet(
        ctx({ userMessages: [said] }),
        {
          experienceId: ROLE,
          text: 'Built REST APIs in TypeScript for the billing team',
        },
      );
      expect(result).toHaveProperty('blocked');
    });
  });

  describe('propose_add_certification', () => {
    it('allows a certification the user named, with their issuer and year', async () => {
      const result = await tools.proposeAddCertification(
        ctx({
          userMessages: [
            'I hold the AWS Certified Developer – Associate from Amazon Web Services since 2023',
          ],
        }),
        {
          name: 'AWS Certified Developer – Associate',
          issuer: 'Amazon Web Services',
          issueDate: '2023',
        },
      );
      expect(result).toHaveProperty('ok', true);
    });

    it('blocks a certification the user never named', async () => {
      const result = await tools.proposeAddCertification(
        ctx({ userMessages: ['I know AWS well'] }),
        {
          name: 'AWS Certified Solutions Architect',
          issuer: null,
          issueDate: null,
        },
      );
      expect(result).toHaveProperty('blocked');
    });

    it('blocks an invented issue year', async () => {
      const result = await tools.proposeAddCertification(
        ctx({ userMessages: ['I have the CKA certification'] }),
        {
          name: 'CKA',
          issuer: null,
          issueDate: '2022',
        },
      );
      expect(result).toHaveProperty('blocked');
    });
  });

  describe('record_declined_keyword', () => {
    it('stores the normalized keyword once and hides it from the gaps', async () => {
      const c = ctx();
      await tools.recordDeclinedKeyword(c, { keyword: 'Kafka' });
      await tools.recordDeclinedKeyword(c, { keyword: 'kafka' });
      expect(declinedRecorded).toEqual(['kafka']);
      expect(tools.jobGaps(c)?.missing.map((m) => m.term)).toEqual([
        'unit testing',
        'GraphQL',
      ]);
    });
  });

  it('get_job_gaps is null for the general conversation', () => {
    expect(tools.jobGaps(ctx({ gaps: null }))).toBeNull();
  });
});
