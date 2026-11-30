'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useAuth } from '@/lib/auth/auth-context';
import type {
  ApplicationStatus,
  Catalog,
  DesignSettings,
  Job,
  JobDescription,
  JobDescriptionSummary,
  ResumeDetail,
  ResumeSummary,
  RevisionComparison,
  RevisionMeta,
} from './resume-types';

const jdsKey = ['job-descriptions'] as const;
const jdKey = (id: string) => ['job-descriptions', id] as const;
const resumesKey = ['resumes'] as const;
const resumeKey = (id: string) => ['resumes', id] as const;

export function useJobDescriptions() {
  const { api } = useAuth();
  return useQuery({
    queryKey: jdsKey,
    queryFn: () => api.get<JobDescriptionSummary[]>('/job-descriptions'),
    refetchInterval: (q) => (q.state.data?.some((j) => j.analysisStatus === 'running') ? 2000 : false),
  });
}

/** Polls while the analysis job runs. */
export function useJobDescription(id: string) {
  const { api } = useAuth();
  return useQuery({
    queryKey: jdKey(id),
    queryFn: () => api.get<JobDescription>(`/job-descriptions/${id}`),
    refetchInterval: (q) => (q.state.data?.analysisStatus === 'running' ? 1500 : false),
  });
}

export function useCreateJobDescription() {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { text: string; title?: string; company?: string; url?: string }) =>
      api.post<{ jobId: string; subjectId: string } | JobDescription>('/job-descriptions', body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jdsKey }),
  });
}

export function useDeleteJobDescription() {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cascade }: { id: string; cascade?: boolean }) =>
      api.delete<void>(`/job-descriptions/${id}${cascade ? '?cascade=true' : ''}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: jdsKey });
      void queryClient.invalidateQueries({ queryKey: resumesKey });
    },
  });
}

export function useReanalyze(id: string) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<unknown>(`/job-descriptions/${id}/reanalyze`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jdKey(id) }),
  });
}

export function useCatalog() {
  const { api } = useAuth();
  return useQuery({ queryKey: ['design-catalog'], queryFn: () => api.get<Catalog>('/design/catalog', { anonymous: true }), staleTime: Infinity });
}

export function useJob(id: string | null) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ['jobs', id],
    queryFn: () => api.get<Job>(`/jobs/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && ['succeeded', 'failed'].includes(q.state.data.status) ? false : 1200),
  });
}

export interface GenerateBody {
  jobDescriptionId: string;
  targetPages: 1 | 2;
  name?: string;
  summaryVariantId?: string | null;
  design?: Partial<DesignSettings>;
}

export function useGenerateResume() {
  const { api } = useAuth();
  return useMutation({ mutationFn: (body: GenerateBody) => api.post<{ jobId: string; subjectId: string }>('/resumes', body) });
}

export function useResumes(filters: { q?: string; status?: ApplicationStatus | '' } = {}) {
  const { api } = useAuth();
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.status) params.set('status', filters.status);
  const qs = params.toString();
  return useQuery({ queryKey: [...resumesKey, qs], queryFn: () => api.get<ResumeSummary[]>(`/resumes${qs ? `?${qs}` : ''}`) });
}

export function useResume(id: string) {
  const { api } = useAuth();
  return useQuery({ queryKey: resumeKey(id), queryFn: () => api.get<ResumeDetail>(`/resumes/${id}`) });
}

export function useUpdateResume(id: string) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name?: string; applicationStatus?: ApplicationStatus }) => api.patch<ResumeDetail>(`/resumes/${id}`, body),
    onSuccess: (detail) => {
      queryClient.setQueryData(resumeKey(id), detail);
      void queryClient.invalidateQueries({ queryKey: resumesKey });
    },
  });
}

export function useDeleteResume() {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/resumes/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resumesKey }),
  });
}

export type BulletAction = 'accept' | 'reject' | 'edit' | 'lock' | 'unlock';

/** Bullet/summary actions; sends the revision the user saw (If-Match) so stale tabs get 412 instead of overwriting. */
export function useBulletAction(resumeId: string, revisionNumber: number | undefined) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ bulletId, action, text }: { bulletId: string; action: BulletAction; text?: string }) =>
      api.patch<ResumeDetail>(`/resumes/${resumeId}/bullets/${encodeURIComponent(bulletId)}`, { action, text }, {
        headers: revisionNumber ? { 'If-Match': String(revisionNumber) } : undefined,
      }),
    onSuccess: (detail) => {
      queryClient.setQueryData(resumeKey(resumeId), detail);
      void queryClient.invalidateQueries({ queryKey: resumesKey });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: resumeKey(resumeId) }),
  });
}

export function useSectionLock(resumeId: string, revisionNumber: number | undefined) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ sectionKey, locked }: { sectionKey: string; locked: boolean }) =>
      api.patch<ResumeDetail>(`/resumes/${resumeId}/sections/${encodeURIComponent(sectionKey)}`, { locked }, {
        headers: revisionNumber ? { 'If-Match': String(revisionNumber) } : undefined,
      }),
    onSuccess: (detail) => queryClient.setQueryData(resumeKey(resumeId), detail),
    onError: () => queryClient.invalidateQueries({ queryKey: resumeKey(resumeId) }),
  });
}

export function useRegenerateSection(resumeId: string) {
  const { api } = useAuth();
  return useMutation({
    mutationFn: (sectionKey: string) => api.post<{ jobId: string }>(`/resumes/${resumeId}/sections/${encodeURIComponent(sectionKey)}/regenerate`),
  });
}

export function useRefreshResume(resumeId: string) {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: resumeKey(resumeId) });
    void queryClient.invalidateQueries({ queryKey: resumesKey });
  }, [queryClient, resumeId]);
}

/** Live preview HTML for an unsaved design (same renderer as the PDF). */
export function usePreview(resumeId: string, design: Partial<DesignSettings> | null, revisionId?: string) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ['resume-preview', resumeId, revisionId ?? null, design],
    queryFn: () => api.post<string>(`/resumes/${resumeId}/preview`, { design }),
    enabled: !!design,
    placeholderData: (previous) => previous,
    staleTime: 60_000,
  });
}

export function useSaveDesign(resumeId: string, revisionNumber: number | undefined) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (design: DesignSettings) =>
      api.put<ResumeDetail>(`/resumes/${resumeId}/design`, design, {
        headers: revisionNumber ? { 'If-Match': String(revisionNumber) } : undefined,
      }),
    onSuccess: (detail) => {
      queryClient.setQueryData(resumeKey(resumeId), detail);
      void queryClient.invalidateQueries({ queryKey: resumesKey });
    },
  });
}

export function useRevisions(resumeId: string, currentRevisionId: string | undefined) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ['resumes', resumeId, 'revisions', currentRevisionId],
    queryFn: () => api.get<RevisionMeta[]>(`/resumes/${resumeId}/revisions`),
  });
}

export function useDuplicateResume() {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<ResumeDetail>(`/resumes/${id}/duplicate`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: resumesKey }),
  });
}

export function useCompare(a: string | null, b: string | null) {
  const { api } = useAuth();
  return useQuery({
    queryKey: ['compare', a, b],
    queryFn: () => api.get<RevisionComparison>(`/resumes/compare?a=${a}&b=${b}`),
    enabled: !!a && !!b,
  });
}

/** Applies one rewrite recommendation through the section-regenerate job (guardrails still enforced server-side). */
export function useApplyRecommendation(resumeId: string) {
  const { api } = useAuth();
  return useMutation({
    mutationFn: ({ sectionKey, recommendationId }: { sectionKey: string; recommendationId: string }) =>
      api.post<{ jobId: string }>(`/resumes/${resumeId}/sections/${encodeURIComponent(sectionKey)}/regenerate`, { recommendationId }),
  });
}

/** Applies several rewrite recommendations as ONE new revision. */
export function useApplyRecommendations(resumeId: string) {
  const { api } = useAuth();
  return useMutation({
    mutationFn: (recommendationIds: string[]) => api.post<{ jobId: string }>(`/resumes/${resumeId}/recommendations/apply`, { recommendationIds }),
  });
}

/** Restores an earlier revision as a new revision (undo / history restore). */
export function useRestoreRevision(resumeId: string, revisionNumber: number | undefined) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (revisionId: string) =>
      api.post<ResumeDetail>(`/resumes/${resumeId}/revisions/${revisionId}/restore`, undefined, {
        headers: revisionNumber ? { 'If-Match': String(revisionNumber) } : undefined,
      }),
    onSuccess: (detail) => {
      queryClient.setQueryData(resumeKey(resumeId), detail);
      void queryClient.invalidateQueries({ queryKey: resumesKey });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: resumeKey(resumeId) }),
  });
}
