import { Injectable, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  AccountDataRegistry,
  type AccountDataContributor,
} from '../account/account-data.registry.js';
import { FabricationGuardrail } from '../ai/guardrails/fabrication.guardrail.js';
import { APP_ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { JobDescriptionsModule } from '../job-descriptions/job-descriptions.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { AssistantTools } from './assistant-tools.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantService } from './assistant.service.js';
import {
  AssistantConversation,
  AssistantMessage,
  AssistantUsage,
  ProfileChangeProposal,
} from './entities.js';
import { SkillIntentFallback } from './skill-intent-fallback.js';
import { ProposalApplier } from './proposal-applier.service.js';
import { AssistantRunner } from './runners/assistant-runner.js';
import { FakeAssistantRunner } from './runners/fake-assistant-runner.js';
import { OpenAiAssistantRunner } from './runners/openai-assistant-runner.js';

/** Conversations cascade with the user (FK); exported with their messages and proposals (FR-050). */
@Injectable()
export class AssistantDataContributor implements AccountDataContributor {
  readonly exportKey = 'assistantConversations';

  constructor(
    private readonly assistant: AssistantService,
    registry: AccountDataRegistry,
  ) {
    registry.register(this);
  }

  export(userId: string): Promise<unknown> {
    return this.assistant.exportFor(userId);
  }
}

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AssistantConversation,
      AssistantMessage,
      AssistantUsage,
      ProfileChangeProposal,
    ]),
    ProfileModule,
    JobDescriptionsModule,
  ],
  controllers: [AssistantController],
  providers: [
    FabricationGuardrail,
    AssistantTools,
    FakeAssistantRunner,
    {
      provide: AssistantRunner,
      inject: [APP_ENV, AssistantTools, FakeAssistantRunner],
      useFactory: (
        env: Env,
        tools: AssistantTools,
        fake: FakeAssistantRunner,
      ): AssistantRunner =>
        env.AI_FAKE ? fake : new OpenAiAssistantRunner(env, tools),
    },
    ProposalApplier,
    SkillIntentFallback,
    AssistantService,
    AssistantDataContributor,
  ],
})
export class AssistantModule {}
