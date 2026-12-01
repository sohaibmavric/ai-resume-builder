import { Injectable } from '@nestjs/common';
import {
  containsTerm,
  normalizeTerm,
  prepareCorpus,
} from '../matching/normalizer.js';
import { AssistantTools, type ToolContext } from './assistant-tools.js';
import {
  parseSkillIntents,
  skillCategoryFor,
  type SkillIntent,
} from './skill-intents.js';

/**
 * Safety net after the model's turn: when the user explicitly asked to add or remove a named skill and the model
 * answered in text without calling the tool, make the call ourselves. It goes through the same guarded tools, so
 * every truthfulness check still applies, and skills the model already tried this turn are skipped.
 */
@Injectable()
export class SkillIntentFallback {
  constructor(private readonly tools: AssistantTools) {}

  /**
   * Returns short user-facing lines to append to the assistant reply. A line is dropped when the model's own reply
   * already names the skill (it said it); the proposal is still created.
   */
  async apply(
    ctx: ToolContext,
    message: string,
    reply = '',
  ): Promise<string[]> {
    const said = prepareCorpus(reply);
    const notes: string[] = [];
    for (const intent of this.intents(ctx, message)) {
      if (ctx.attempted.has(`${intent.kind}:${normalizeTerm(intent.name)}`))
        continue;
      const note = await this.run(ctx, intent);
      if (!containsTerm(said, intent.name)) notes.push(note);
    }
    return notes;
  }

  private intents(ctx: ToolContext, message: string): SkillIntent[] {
    const intents = parseSkillIntents(message);
    // "Yes" to "Do you have Kafka?" is an explicit add of exactly that keyword.
    for (const name of this.tools.affirmedGapTerms(ctx))
      if (
        !intents.some(
          (i) =>
            i.kind === 'add' && normalizeTerm(i.name) === normalizeTerm(name),
        )
      )
        intents.push({ kind: 'add', name });
    return intents;
  }

  private async run(ctx: ToolContext, intent: SkillIntent): Promise<string> {
    const { name } = intent;
    if (intent.kind === 'remove') {
      const result = await this.tools.proposeRemoveSkill(ctx, { name });
      if ('ok' in result)
        return `I've prepared removing ${name} for you to approve.`;
      return result.reason === 'pending'
        ? `A card to remove ${name} is already waiting for your decision.`
        : `${name} isn't in your skills, so there is nothing to remove.`;
    }
    const result = await this.tools.proposeAddSkill(ctx, {
      name,
      category: skillCategoryFor(ctx.gaps, name),
    });
    if ('ok' in result)
      return `I've prepared adding ${name} for you to approve.`;
    switch (result.reason) {
      case 'already_in_profile':
        return `${name} is already in your skills.`;
      case 'declined':
        return `You told me you don't have ${name}, so I didn't add it. Say so again if that changed.`;
      case 'pending':
        return `A card to add ${name} is already waiting for your decision.`;
      default:
        return `I didn't add ${name} because you haven't said you have it.`;
    }
  }
}
