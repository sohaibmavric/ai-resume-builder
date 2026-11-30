import { describe, expect, it } from 'vitest';
import { FabricationGuardrail } from '../ai/guardrails/fabrication.guardrail.js';
import type { ProfileAggregate } from '../profile/profile.view.js';
import type { ProposalPayload, ProposalType } from './assistant.schemas.js';
import { AssistantTools, type ToolContext } from './assistant-tools.js';
import { SkillIntentFallback } from './skill-intent-fallback.js';

const tools = new AssistantTools(new FabricationGuardrail());
const fallback = new SkillIntentFallback(tools);

function ctx(message: string, extra: Partial<ToolContext> = {}) {
  const created: Array<{ type: ProposalType; payload: ProposalPayload }> = [];
  const context: ToolContext = {
    profile: {
      skills: [{ id: 's1', name: 'Redis', category: 'technical' }],
      experiences: [],
      certifications: [],
    } as unknown as ProfileAggregate,
    userMessages: [message],
    lastAssistantMessage: null,
    declined: new Set(),
    gaps: null,
    pending: [],
    attempted: new Set(),
    createProposal: async (type, payload) => {
      created.push({ type, payload });
      context.pending.push({ type, payload });
      return `p${created.length}`;
    },
    recordDeclined: async () => undefined,
    ...extra,
  };
  return { context, created };
}

describe('SkillIntentFallback', () => {
  it('creates a card per skill when the model made no call', async () => {
    const { context, created } = ctx('add Kafka and Terraform');
    const notes = await fallback.apply(context, 'add Kafka and Terraform');
    expect(created.map((c) => c.payload)).toEqual([
      { name: 'Kafka', category: 'technical' },
      { name: 'Terraform', category: 'technical' },
    ]);
    expect(notes).toHaveLength(2);
  });

  it('creates a remove card for an existing skill', async () => {
    const { context, created } = ctx('remove redis');
    await fallback.apply(context, 'remove redis');
    expect(created).toEqual([
      { type: 'remove_skill', payload: { skillId: 's1', name: 'Redis' } },
    ]);
  });

  it('does not duplicate when the model already called the tool', async () => {
    const { context, created } = ctx('add Kafka');
    await tools.proposeAddSkill(context, { name: 'Kafka', category: 'tool' });
    const notes = await fallback.apply(context, 'add Kafka');
    expect(created).toHaveLength(1);
    expect(notes).toEqual([]);
  });

  it('stays quiet when the model tried and a guard blocked (it explains itself)', async () => {
    const { context, created } = ctx('add Redis');
    await tools.proposeAddSkill(context, { name: 'Redis', category: 'tool' });
    expect(await fallback.apply(context, 'add Redis')).toEqual([]);
    expect(created).toHaveLength(0);
  });

  it('explains when a guard blocks', async () => {
    const a = ctx('add Redis');
    expect(await fallback.apply(a.context, 'add Redis')).toEqual([
      'Redis is already in your skills.',
    ]);
    const b = ctx('remove jQuery');
    expect(await fallback.apply(b.context, 'remove jQuery')).toEqual([
      "jQuery isn't in your skills, so there is nothing to remove.",
    ]);
    const c = ctx('add Kafka', { declined: new Set(['kafka']) });
    expect((await fallback.apply(c.context, 'add Kafka'))[0]).toMatch(
      /don't have Kafka/,
    );
    expect(a.created.concat(b.created, c.created)).toHaveLength(0);
  });

  it('turns a "yes" to a single-keyword question into an add with the keyword category', async () => {
    const { context, created } = ctx('Yes, at Acme', {
      gaps: {
        jobDescriptionId: 'j',
        title: null,
        company: null,
        score: 50,
        missing: [{ term: 'Kafka', importance: 'required', category: 'tool' }],
      },
      lastAssistantMessage: 'Do you have hands-on experience with Kafka?',
    });
    await fallback.apply(context, 'Yes, at Acme');
    expect(created[0]).toEqual({
      type: 'add_skill',
      payload: { name: 'Kafka', category: 'tool' },
    });
  });

  it('does not repeat in a note what the model reply already said', async () => {
    const { context, created } = ctx('add Kafka');
    const notes = await fallback.apply(
      context,
      'add Kafka',
      'Sure, I will add Kafka for you.',
    );
    expect(created).toHaveLength(1);
    expect(notes).toEqual([]);
  });

  it('creates nothing for questions or retractions', async () => {
    for (const m of ['Should I add Kafka?', 'add Kafka, actually no']) {
      const { context, created } = ctx(m);
      expect(await fallback.apply(context, m)).toEqual([]);
      expect(created).toHaveLength(0);
    }
  });

  it('creates nothing for bulk or negated requests', async () => {
    for (const m of [
      'Just add all the missing keywords so I get 100%',
      "don't add Kafka",
      "I don't have Kafka",
    ]) {
      const { context, created } = ctx(m);
      expect(await fallback.apply(context, m)).toEqual([]);
      expect(created).toHaveLength(0);
    }
  });
});
