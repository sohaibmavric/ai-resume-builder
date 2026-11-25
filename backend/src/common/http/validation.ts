import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ApiException } from '../filters/api-exception.filter.js';

/** Global pipe: validates every parameter that declares a zod `schema`; answers 422 with field details. */
export function createValidationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      new ApiException(
        422,
        'VALIDATION_FAILED',
        'Validation failed',
        issues.map((issue) => ({
          field: (issue.path ?? [])
            .map((p) =>
              typeof p === 'object' && p !== null && 'key' in p
                ? String(p.key)
                : String(p),
            )
            .join('.'),
          message: issue.message,
        })),
      ),
  });
}
