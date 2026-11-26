'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth/auth-context';
import type { JobAccepted, MergeAction, MergeResult, Profile, ProfileDraft, SectionName, Upload } from './types';

export const profileKey = ['profile'] as const;
export const uploadKey = (id: string) => ['uploads', id] as const;

export function useProfile() {
  const { api } = useAuth();
  return useQuery({ queryKey: profileKey, queryFn: () => api.get<Profile>('/profile') });
}

/** Every profile write returns the full profile: write it straight into the cache. */
function useProfileWrite<TVars>(write: (vars: TVars) => Promise<Profile>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: write,
    onSuccess: (profile) => queryClient.setQueryData(profileKey, profile),
  });
}

export function useUpdateHeader() {
  const { api } = useAuth();
  return useProfileWrite((body: Partial<Pick<Profile, 'fullName' | 'headline' | 'email' | 'phone' | 'location' | 'links'>>) =>
    api.patch<Profile>('/profile', body),
  );
}

export function useSaveEntry(section: SectionName) {
  const { api } = useAuth();
  return useProfileWrite(({ id, body }: { id?: string; body: Record<string, unknown> }) =>
    id ? api.put<Profile>(`/profile/${section}/${id}`, body) : api.post<Profile>(`/profile/${section}`, body),
  );
}

export function useDeleteEntry(section: SectionName) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/profile/${section}/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: profileKey }),
  });
}

export function useReorder(section: SectionName) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => api.put<void>(`/profile/${section}/reorder`, { ids }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: profileKey }),
  });
}

export function useStartUpload() {
  const { api } = useAuth();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return api.post<JobAccepted>('/uploads', form);
    },
  });
}

/** Polls while the AI parse job runs. */
export function useUpload(id: string) {
  const { api } = useAuth();
  return useQuery({
    queryKey: uploadKey(id),
    queryFn: () => api.get<Upload>(`/uploads/${id}`),
    refetchInterval: (query) => (query.state.data?.status === 'parsing' ? 1500 : false),
  });
}

export function useConfirmUpload(id: string) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { draft: ProfileDraft; decisions: Array<{ key: string; action: MergeAction }> }) =>
      api.post<{ profile: Profile; result: MergeResult }>(`/uploads/${id}/confirm`, body),
    onSuccess: ({ profile }) => {
      queryClient.setQueryData(profileKey, profile);
      void queryClient.invalidateQueries({ queryKey: uploadKey(id) });
    },
  });
}

export function useUploadAction(id: string, action: 'discard' | 'reparse') {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<unknown>(`/uploads/${id}/${action}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: uploadKey(id) }),
  });
}
