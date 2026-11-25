import { z } from 'zod';
import { JobError } from '../../jobs/job-handler.js';
import type { AgentSpec } from './agent-runner.js';
import { FakeAgentRunner } from './fake-agent-runner.js';

const spec: AgentSpec<z.ZodObject<{ words: z.ZodNumber }>> = {
  name: 'word_counter',
  instructions: 'Count words',
  model: 'fast',
  outputType: z.object({ words: z.number().int() }),
  fake: (input) => ({ words: input.split(/\s+/).filter(Boolean).length }),
};

describe('FakeAgentRunner', () => {
  it('returns the spec fake output, validated', async () => {
    const runner = new FakeAgentRunner();
    await expect(runner.run(spec, 'one two three')).resolves.toEqual({
      words: 3,
    });
    expect(runner.calls).toEqual([
      { agent: 'word_counter', input: 'one two three' },
    ]);
  });

  it('rejects overrides that violate the schema', async () => {
    const runner = new FakeAgentRunner();
    runner.respondWith('word_counter', () => ({ words: 'many' }));
    await expect(runner.run(spec, 'x')).rejects.toMatchObject({
      code: 'AI_INVALID_OUTPUT',
    });
  });

  it('can simulate failures', async () => {
    const runner = new FakeAgentRunner();
    runner.respondWith('word_counter', () => new JobError('AI_FAILED'));
    await expect(runner.run(spec, 'x')).rejects.toMatchObject({
      code: 'AI_FAILED',
    });
  });

  it('honours an aborted signal', async () => {
    const runner = new FakeAgentRunner();
    await expect(
      runner.run(spec, 'x', { signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ code: 'AI_TIMEOUT' });
  });
});
