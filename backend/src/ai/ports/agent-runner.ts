import type { OutputGuardrail } from '@openai/agents';
import type { z } from 'zod';

/**
 * Everything needed to run one specialist agent. Domain services depend on this description and on the
 * `AgentRunner` port, never on the SDK directly (Constitution V).
 */
export interface AgentSpec<TSchema extends z.ZodType = z.ZodType> {
  /** Stable snake_case id; also selects the `AI_MODEL_<NAME>` env override. */
  readonly name: string;
  readonly instructions: string;
  readonly outputType: TSchema;
  /** `fast` = cheaper model for extraction-style steps. */
  readonly model: 'default' | 'fast';
  readonly temperature?: number;
  readonly outputGuardrails?: OutputGuardrail<TSchema>[];
  /**
   * Deterministic offline response used when `AI_FAKE=true` (tests, local dev without a key).
   * Its result is validated against `outputType`, so fakes cannot drift from the schema.
   */
  readonly fake: (input: string) => z.input<TSchema>;
}

export interface AgentRunOptions {
  signal?: AbortSignal;
}

/** Port: runs an agent spec on input text and returns schema-validated structured output. */
export abstract class AgentRunner {
  abstract run<TSchema extends z.ZodType>(
    spec: AgentSpec<TSchema>,
    input: string,
    options?: AgentRunOptions,
  ): Promise<z.output<TSchema>>;
}
