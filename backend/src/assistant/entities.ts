import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { ProposalPayload, ProposalType } from './assistant.schemas.js';

@Entity({ name: 'assistant_conversations' })
export class AssistantConversation {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  /** null = the general conversation. */
  @Column({ type: 'uuid', nullable: true }) jobDescriptionId: string | null;
  /** Agent input items replayed into run() (capped). */
  @Column({ type: 'jsonb', default: [] }) sdkHistory: unknown[];
  /** Normalized keywords the user said they do not have: never proposed again in this conversation. */
  @Column({ type: 'text', array: true, default: '{}' })
  declinedKeywords: string[];
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}

export type MessageRole = 'user' | 'assistant';

@Entity({ name: 'assistant_messages' })
export class AssistantMessage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) conversationId: string;
  @Column({ type: 'varchar', length: 10 }) role: MessageRole;
  @Column({ type: 'text' }) text: string;
  /** Server-added lines (skill-intent fallback). Shown after `text` but never part of what the model said. */
  @Column({ type: 'text', nullable: true }) note: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** Append-only record of one AI-backed user message: survives clearing a conversation, so the quota cannot be reset. */
@Entity({ name: 'assistant_usage' })
export class AssistantUsage {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) userId: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}

/** 'gap' = suggested by the app for a missing job keyword; 'chat' = proposed in the conversation. */
export type ProposalOrigin = 'gap' | 'chat';

export type ProposalStatus = 'pending' | 'applied' | 'rejected' | 'failed';

@Entity({ name: 'profile_change_proposals' })
export class ProfileChangeProposal {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid' }) conversationId: string;
  @Column({ type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 30 }) type: ProposalType;
  @Column({ type: 'jsonb' }) payload: ProposalPayload;
  @Column({ type: 'uuid', array: true, default: '{}' })
  sourceMessageIds: string[];
  @Column({ type: 'varchar', length: 10, default: 'chat' })
  origin: ProposalOrigin;
  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status: ProposalStatus;
  @Column({ type: 'varchar', length: 60, nullable: true }) errorCode:
    string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @Column({ type: 'timestamptz', nullable: true }) decidedAt: Date | null;
}
