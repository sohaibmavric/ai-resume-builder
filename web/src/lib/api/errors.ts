export interface ApiErrorDetail {
  field: string;
  message: string;
}

/** Mirrors the backend `Error` schema (contracts/openapi.yaml). */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  static async fromResponse(res: Response): Promise<ApiError> {
    try {
      const body = (await res.json()) as Partial<{ code: string; message: string; details: ApiErrorDetail[] }>;
      return new ApiError(res.status, body.code ?? 'ERROR', body.message ?? res.statusText, body.details ?? []);
    } catch {
      return new ApiError(res.status, 'ERROR', res.statusText || 'Request failed');
    }
  }

  /** Field-level messages keyed by field path, for forms. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries(this.details.map((d) => [d.field, d.message]));
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.statusCode === 429) return 'Too many attempts. Please wait a minute and try again.';
    return error.message;
  }
  return 'Network error. Check your connection and try again.';
}
