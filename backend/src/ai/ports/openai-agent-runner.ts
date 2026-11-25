import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  Agent,
  OutputGuardrailTripwireTriggered,
  run,
  setDefaultOpenAIKey,
  setTracingDisabled,
} from '@openai/agents';
import type { z } from 'zod';
import { APP_ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { JobError } from '../../jobs/job-handler.js';
import {
  AgentRunner,
  type AgentRunOptions,
  type AgentSpec,
} from './agent-runner.js';

/** Real adapter over the OpenAI Agents SDK. */
@Injectable()
export class OpenAiAgentRunner extends AgentRunner {
  private readonly logger = new Logger(OpenAiAgentRunner.name);
  private readonly agents = new Map<string, Agent<unknown, z.ZodType>>();

  constructor(@Inject(APP_ENV) private readonly env: Env) {
    super();
    if (env.OPENAI_API_KEY) setDefaultOpenAIKey(env.OPENAI_API_KEY);
    setTracingDisabled(!env.AI_TRACING);
  }

  async run<TSchema extends z.ZodType>(
    spec: AgentSpec<TSchema>,
    input: string,
    options: AgentRunOptions = {},
  ): Promise<z.output<TSchema>> {
    if (!this.env.OPENAI_API_KEY)
      throw new JobError('AI_NOT_CONFIGURED', 'OPENAI_API_KEY is not set');
    const agent = this.agentFor(spec);
    const timeout = AbortSignal.timeout(this.env.AI_TIMEOUT_MS);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout;
    try {
      const result = await run(agent, input, { signal, maxTurns: 3 });
      if (result.finalOutput === undefined)
        throw new JobError('AI_EMPTY_OUTPUT');
      // The SDK already parsed with the zod schema; parse again to get the schema's output type.
      return spec.outputType.parse(result.finalOutput) as z.output<TSchema>;
    } catch (error) {
      if (error instanceof JobError) throw error;
      if (error instanceof OutputGuardrailTripwireTriggered)
        throw new JobError('AI_GUARDRAIL_TRIPPED');
      if (signal.aborted) throw new JobError('AI_TIMEOUT');
      // Never log the error message: it may echo prompt content (resume PII).
      this.logger.error(
        `Agent ${spec.name} failed: ${(error as Error)?.name ?? 'Error'}`,
      );
      throw new JobError('AI_FAILED');
    }
  }

  modelFor(spec: Pick<AgentSpec, 'name' | 'model'>): string {
    const override = process.env[`AI_MODEL_${spec.name.toUpperCase()}`];
    if (override) return override;
    return spec.model === 'fast'
      ? this.env.AI_MODEL_FAST
      : this.env.AI_MODEL_DEFAULT;
  }

  private agentFor<TSchema extends z.ZodType>(
    spec: AgentSpec<TSchema>,
  ): Agent<unknown, TSchema> {
    const cached = this.agents.get(spec.name);
    if (cached) return cached as unknown as Agent<unknown, TSchema>;
    const agent = new Agent<unknown, TSchema>({
      name: spec.name,
      instructions: spec.instructions,
      model: this.modelFor(spec),
      outputType: spec.outputType,
      modelSettings:
        spec.temperature === undefined ? {} : { temperature: spec.temperature },
      outputGuardrails: spec.outputGuardrails ?? [],
    });
    this.agents.set(spec.name, agent as unknown as Agent<unknown, z.ZodType>);
    return agent;
  }
}
