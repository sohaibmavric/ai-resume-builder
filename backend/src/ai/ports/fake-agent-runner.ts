import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { JobError } from '../../jobs/job-handler.js';
import {
  AgentRunner,
  type AgentRunOptions,
  type AgentSpec,
} from './agent-runner.js';

export interface RecordedCall {
  agent: string;
  input: string;
}

/**
 * Offline adapter (`AI_FAKE=true`): returns each spec's deterministic `fake()` output, validated against its
 * schema. Tests can override a single agent's response with `respondWith()` and inspect `calls`.
 */
@Injectable()
export class FakeAgentRunner extends AgentRunner {
  readonly calls: RecordedCall[] = [];
  private readonly overrides = new Map<string, (input: string) => unknown>();

  async run<TSchema extends z.ZodType>(
    spec: AgentSpec<TSchema>,
    input: string,
    options: AgentRunOptions = {},
  ): Promise<z.output<TSchema>> {
    if (options.signal?.aborted) throw new JobError('AI_TIMEOUT');
    this.calls.push({ agent: spec.name, input });
    const respond = this.overrides.get(spec.name) ?? spec.fake;
    const raw = respond(input);
    if (raw instanceof Error) throw raw;
    const parsed = spec.outputType.safeParse(raw);
    if (!parsed.success)
      throw new JobError(
        'AI_INVALID_OUTPUT',
        `Fake output for ${spec.name} does not match its schema`,
      );
    return parsed.data as z.output<TSchema>;
  }

  /** Overrides one agent's response (return an Error to simulate a failure). */
  respondWith(agentName: string, respond: (input: string) => unknown): void {
    this.overrides.set(agentName, respond);
  }

  reset(): void {
    this.overrides.clear();
    this.calls.length = 0;
  }
}
