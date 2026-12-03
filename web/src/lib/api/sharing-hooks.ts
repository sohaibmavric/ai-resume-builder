'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth/auth-context';

export interface ShareLink {
  id: string;
  token: string;
  url: string;
  hideContact: boolean;
  hasPassword: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  viewCount: number;
  views: number;
  createdAt: string;
}

export interface CreateShareLinkInput {
  expiresInDays?: number;
  password?: string;
  hideContact?: boolean;
}

const linksKey = (resumeId: string) => ['share-links', resumeId] as const;

export function useShareLinks(resumeId: string) {
  const { api } = useAuth();
  return useQuery({
    queryKey: linksKey(resumeId),
    queryFn: () => api.get<ShareLink[]>(`/resumes/${resumeId}/share-links`),
  });
}

export function useCreateShareLink(resumeId: string) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateShareLinkInput) => api.post<ShareLink>(`/resumes/${resumeId}/share-links`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: linksKey(resumeId) }),
  });
}

export function useRevokeShareLink(resumeId: string) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (linkId: string) => api.delete<void>(`/resumes/${resumeId}/share-links/${linkId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: linksKey(resumeId) }),
  });
}
