import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  Agent,
  MaxTurnsExceededError,
  run,
  setDefaultOpenAIKey,
  setTracingDisabled,
  tool,
  user,
  type AgentInputItem,
  type RunContext,
} from '@openai/agents';
import { z } from 'zod';
import { ApiException } from '../../common/filters/api-exception.filter.js';
import { APP_ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { SKILL_CATEGORIES } from '../../profile/entities/sections.entity.js';
import { ASSISTANT_INSTRUCTIONS } from '../assistant.prompt.js';
import { AssistantTools, type ToolContext } from '../assistant-tools.js';
import {
  AssistantRunner,
  type AssistantTurnInput,
  type AssistantTurnOutput,
} from './assistant-runner.js';

const MAX_TURNS = 8;

function ctxOf(runContext?: RunContext<ToolContext>): ToolContext {
  if (!runContext) throw new Error('Tool called without run context');
  return runContext.context;
}

/** Real adapter: one tool-using Agent; the tools are the guarded functions in AssistantTools (research R2). */
@Injectable()
export class OpenAiAssistantRunner extends AssistantRunner {
  private readonly logger = new Logger(OpenAiAssistantRunner.name);
  private readonly agent: Agent<ToolContext>;

  constructor(
    @Inject(APP_ENV) private readonly env: Env,
    tools: AssistantTools,
  ) {
    super();
    if (env.OPENAI_API_KEY) setDefaultOpenAIKey(env.OPENAI_API_KEY);
    setTracingDisabled(!env.AI_TRACING);
    this.agent = new Agent<ToolContext>({
      name: 'profile_assistant',
      instructions: ASSISTANT_INSTRUCTIONS,
      model: process.env.AI_MODEL_PROFILE_ASSISTANT ?? env.AI_MODEL_DEFAULT,
      modelSettings: { temperature: 0.3 },
      tools: [
        tool({
          name: 'get_profile_overview',
          description:
            'Roles (with ids and current bullets), skills and certifications in the user profile.',
          parameters: z.object({}),
          execute: (_input, rc?: RunContext<ToolContext>) =>
            tools.profileOverview(ctxOf(rc)),
        }),
        tool({
          name: 'get_job_gaps',
          description:
            'The current job: title, live match score, missing keywords (required first) and keywords the user declined. null in the general conversation.',
          parameters: z.object({}),
          execute: (_input, rc?: RunContext<ToolContext>) =>
            tools.jobGaps(ctxOf(rc)),
        }),
        tool({
          name: 'propose_add_skill',
          description:
            'Propose adding a skill the user said they have. The user approves it in the UI.',
          parameters: z.object({
            name: z.string().max(80),
            category: z.enum(SKILL_CATEGORIES),
          }),
          execute: (input, rc?: RunContext<ToolContext>) =>
            tools.proposeAddSkill(ctxOf(rc), input),
        }),
        tool({
          name: 'propose_remove_skill',
          description:
            'Propose removing a skill from the profile skills list (experience text is not changed).',
          parameters: z.object({ name: z.string().max(80) }),
          execute: (input, rc?: RunContext<ToolContext>) =>
            tools.proposeRemoveSkill(ctxOf(rc), input),
        }),
        tool({
          name: 'propose_add_bullet',
          description:
            "Propose an achievement bullet on one existing role (id from get_profile_overview), written only from the user's own words and numbers.",
          parameters: z.object({
            experienceId: z.string(),
            text: z.string().max(500),
          }),
          execute: (input, rc?: RunContext<ToolContext>) =>
            tools.proposeAddBullet(ctxOf(rc), input),
        }),
        tool({
          name: 'propose_add_certification',
          description:
            'Propose a certification the user named. issuer/issueDate (YYYY or YYYY-MM) only if they said them.',
          parameters: z.object({
            name: z.string().max(200),
            issuer: z.string().max(160).nullable(),
            issueDate: z.string().max(7).nullable(),
          }),
          execute: (input, rc?: RunContext<ToolContext>) =>
            tools.proposeAddCertification(ctxOf(rc), input),
        }),
        tool({
          name: 'record_declined_keyword',
          description:
            'Remember that the user does not have this keyword, so it is never proposed again.',
          parameters: z.object({ keyword: z.string().max(120) }),
          execute: (input, rc?: RunContext<ToolContext>) =>
            tools.recordDeclinedKeyword(ctxOf(rc), input),
        }),
      ],
    });
  }

  async turn(input: AssistantTurnInput): Promise<AssistantTurnOutput> {
    if (!this.env.OPENAI_API_KEY)
      throw new ApiException(
        503,
        'AI_NOT_CONFIGURED',
        'The assistant is not configured on this server.',
      );
    const timeout = AbortSignal.timeout(this.env.AI_TIMEOUT_MS);
    const signal = input.signal
      ? AbortSignal.any([input.signal, timeout])
      : timeout;
    try {
      const result = await run(
        this.agent,
        [...(input.history as AgentInputItem[]), user(input.message)],
        {
          context: input.context,
          maxTurns: MAX_TURNS,
          signal,
        },
      );
      const reply =
        typeof result.finalOutput === 'string' ? result.finalOutput.trim() : '';
      return {
        reply:
          reply ||
          'Sorry, I lost my train of thought. Could you say that again?',
        history: result.history,
      };
    } catch (error) {
      if (error instanceof MaxTurnsExceededError)
        throw new ApiException(
          502,
          'AI_FAILED',
          'The assistant got stuck. Try rephrasing.',
        );
      if (signal.aborted)
        throw new ApiException(
          504,
          'AI_TIMEOUT',
          'The assistant took too long. Try again.',
        );
      // Never log the message: it may echo profile content (PII).
      this.logger.error(
        `Assistant turn failed: ${(error as Error)?.name ?? 'Error'}`,
      );
      throw new ApiException(
        502,
        'AI_FAILED',
        'The assistant is unavailable right now. Try again.',
      );
    }
  }
}
