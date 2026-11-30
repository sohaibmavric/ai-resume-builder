'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth/auth-context';
import { profileKey } from './profile-hooks';

/** Mirrors specs/002-profile-assistant/contracts/assistant.md. */
export type ProposalType = 'add_skill' | 'remove_skill' | 'add_bullet' | 'add_certification';
export type ProposalStatus = 'pending' | 'applied' | 'rejected' | 'failed';

export type ProposalPayload =
  | { name: string; category: string }
  | { skillId: string; name: string }
  | { experienceId: string; roleLabel: string; text: string }
  | { name: string; issuer: string | null; issueDate: string | null };

export interface Proposal {
  id: string;
  type: ProposalType;
  payload: ProposalPayload;
  /** 'gap' = suggested by the app for a missing job keyword; 'chat' = proposed in the conversation. */
  origin: 'gap' | 'chat';
  status: ProposalStatus;
  errorCode: string | null;
  sourceMessageIds: string[];
  createdAt: string;
  decidedAt: string | null;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  jobDescriptionId: string | null;
  job: {
    id: string;
    title: string | null;
    company: string | null;
    matchScore: number;
    missing: Array<{
      term: string;
      importance: 'required' | 'preferred' | 'mentioned';
      category: string;
    }>;
  } | null;
  declinedKeywords: string[];
  messages: AssistantMessage[];
  proposals: Proposal[];
}

export const conversationKey = (jobDescriptionId: string | null) =>
  ['assistant', jobDescriptionId ?? 'general'] as const;

const query = (jobDescriptionId: string | null) =>
  jobDescriptionId ? `?jobDescriptionId=${encodeURIComponent(jobDescriptionId)}` : '';

export function useConversation(jobDescriptionId: string | null, enabled = true) {
  const { api } = useAuth();
  return useQuery({
    queryKey: conversationKey(jobDescriptionId),
    queryFn: () => api.get<Conversation>(`/assistant/conversation${query(jobDescriptionId)}`),
    enabled,
  });
}

/** Every assistant call returns the whole conversation: write it into the cache. */
function useConversationWrite<TVars>(jobDescriptionId: string | null, write: (vars: TVars) => Promise<Conversation>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (conversation) => queryClient.setQueryData(conversationKey(jobDescriptionId), conversation),
  });
}

export function useSendMessage(jobDescriptionId: string | null) {
  const { api } = useAuth();
  return useConversationWrite(jobDescriptionId, (text: string) =>
    api.post<Conversation>('/assistant/messages', jobDescriptionId ? { jobDescriptionId, text } : { text }),
  );
}

/** Approving changes the profile: refresh the profile and every job match. */
export function useDecideProposal(jobDescriptionId: string | null) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision, text }: { id: string; decision: 'approve' | 'reject'; text?: string }) =>
      api.post<Conversation>(
        `/assistant/proposals/${id}/${decision}`,
        decision === 'approve' ? (text ? { text } : {}) : undefined,
      ),
    // A 409 (already decided / stale) means the card on screen is out of date: show its real status.
    onError: () => queryClient.invalidateQueries({ queryKey: conversationKey(jobDescriptionId) }),
    onSuccess: (conversation, { decision }) => {
      queryClient.setQueryData(conversationKey(jobDescriptionId), conversation);
      if (decision === 'approve') {
        void queryClient.invalidateQueries({ queryKey: profileKey });
        void queryClient.invalidateQueries({ queryKey: ['job-descriptions'] });
        // Other conversations show live scores too.
        void queryClient.invalidateQueries({
          queryKey: ['assistant'],
          predicate: (q) => q.queryKey[1] !== (jobDescriptionId ?? 'general'),
        });
      }
    },
  });
}

export function useClearConversation(jobDescriptionId: string | null) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>(`/assistant/conversation${query(jobDescriptionId)}`),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: conversationKey(jobDescriptionId),
      }),
  });
}
