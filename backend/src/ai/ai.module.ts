import { Global, Module } from '@nestjs/common';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { AgentRunner } from './ports/agent-runner.js';
import { FakeAgentRunner } from './ports/fake-agent-runner.js';
import { OpenAiAgentRunner } from './ports/openai-agent-runner.js';

@Global()
@Module({
  providers: [
    FakeAgentRunner,
    {
      provide: AgentRunner,
      inject: [APP_ENV, FakeAgentRunner],
      useFactory: (env: Env, fake: FakeAgentRunner): AgentRunner =>
        env.AI_FAKE ? fake : new OpenAiAgentRunner(env),
    },
  ],
  exports: [AgentRunner, FakeAgentRunner],
})
export class AiModule {}
