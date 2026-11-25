import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: { field: string; message: string }[];
}

const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  412: 'PRECONDITION_FAILED',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'VALIDATION_FAILED',
  429: 'RATE_LIMITED',
};

/** Domain errors thrown by services carry their own machine-readable code. */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly details?: ApiErrorBody['details'],
  ) {
    super(message, status);
  }
}

/** Shapes every error as the contract's `Error` schema. Never echoes request bodies (PII). */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request>();

    if (!(exception instanceof HttpException)) {
      const name = exception instanceof Error ? exception.name : 'UnknownError';
      this.logger.error(
        `${req.method} ${req.path} failed: ${name}`,
        exception instanceof Error ? exception.stack : undefined,
      );
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Something went wrong',
      } satisfies ApiErrorBody);
      return;
    }

    const status = exception.getStatus();
    const body: ApiErrorBody = {
      statusCode: status,
      code: CODE_BY_STATUS[status] ?? 'ERROR',
      message: exception.message,
    };

    if (exception instanceof ApiException) {
      body.code = exception.code;
      if (exception.details) body.details = exception.details;
    } else {
      const response = exception.getResponse();
      if (typeof response === 'object' && response !== null) {
        const r = response as {
          message?: unknown;
          errorCode?: unknown;
          details?: ApiErrorBody['details'];
        };
        if (typeof r.message === 'string') body.message = r.message;
        if (Array.isArray(r.message)) body.message = r.message.join('; ');
        if (r.details) body.details = r.details;
      }
    }

    const headers = (
      exception as { getHeaders?: () => Record<string, string> }
    ).getHeaders?.();
    if (headers)
      for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.status(status).json(body);
  }
}
