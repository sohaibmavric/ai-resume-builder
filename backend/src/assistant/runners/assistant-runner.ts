import type { ToolContext } from '../assistant-tools.js';

export interface AssistantTurnInput {
  /** SDK input items from earlier turns (already capped by the service). */
  history: unknown[];
  message: string;
  context: ToolContext;
  signal?: AbortSignal;
}

export interface AssistantTurnOutput {
  reply: string;
  /** Full history after this turn, to persist and replay next time. */
  history: unknown[];
}

/** Port: one conversational turn of the profile assistant (Constitution V: the SDK stays behind it). */
export abstract class AssistantRunner {
  abstract turn(input: AssistantTurnInput): Promise<AssistantTurnOutput>;
}
