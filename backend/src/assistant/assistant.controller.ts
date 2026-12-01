import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import type { AuthUser } from '../users/users.repository.js';
import { approveSchema, sendMessageSchema } from './assistant.schemas.js';
import {
  AssistantService,
  type ConversationView,
} from './assistant.service.js';

const idSchema = z.uuid();
const jobIdSchema = z.uuid().optional();

/** Profile assistant (specs/002-profile-assistant/contracts/assistant.md). Thin: all logic is in the service. */
@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('conversation')
  conversation(
    @CurrentUser() user: AuthUser,
    @Query('jobDescriptionId', { schema: jobIdSchema })
    jobDescriptionId?: string,
  ): Promise<ConversationView> {
    return this.assistant.getConversation(user.id, jobDescriptionId);
  }

  /** Each message is an AI call: rate limited on top of the daily quota. */
  @Post('messages')
  @HttpCode(200)
  @Throttle({
    default: {
      ttl: 60_000,
      limit: () => Number(process.env.THROTTLE_ASSISTANT_LIMIT ?? 20),
    },
  })
  send(
    @CurrentUser() user: AuthUser,
    @Body({ schema: sendMessageSchema })
    body: z.infer<typeof sendMessageSchema>,
  ): Promise<ConversationView> {
    return this.assistant.sendMessage(
      user.id,
      body.jobDescriptionId,
      body.text,
    );
  }

  @Post('proposals/:id/approve')
  @HttpCode(200)
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: approveSchema }) body: z.infer<typeof approveSchema>,
  ): Promise<ConversationView> {
    return this.assistant.approve(user.id, id, body.text);
  }

  @Post('proposals/:id/reject')
  @HttpCode(200)
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<ConversationView> {
    return this.assistant.reject(user.id, id);
  }

  @Delete('conversation')
  @HttpCode(204)
  async clear(
    @CurrentUser() user: AuthUser,
    @Query('jobDescriptionId', { schema: jobIdSchema })
    jobDescriptionId?: string,
  ): Promise<void> {
    await this.assistant.clear(user.id, jobDescriptionId);
  }
}
