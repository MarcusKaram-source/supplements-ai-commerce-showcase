export interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    statusCode: number,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('VALIDATION_ERROR', message, 400, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    code = 'INVALID_SIGNATURE',
    message = 'Authentication or webhook signature verification failed',
    details?: Record<string, unknown>,
  ) {
    super(code, message, 401, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('FORBIDDEN', message, 403, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('NOT_FOUND', message, 404, details);
  }
}

export class ConflictError extends AppError {
  constructor(
    code = 'CONFLICT',
    message = 'Resource state conflict',
    details?: Record<string, unknown>,
  ) {
    super(code, message, 409, details);
  }
}

export class InsufficientStockError extends ConflictError {
  constructor(
    sku: string,
    requestedQty: number,
    availableQty: number,
  ) {
    super(
      'INSUFFICIENT_STOCK',
      `Insufficient sellable stock for SKU ${sku}: requested ${requestedQty}, available ${availableQty}`,
      { sku, requestedQty, availableQty },
    );
  }
}

export class AdapterError extends AppError {
  public readonly provider: string;
  public readonly upstreamStatus?: number;

  constructor(
    provider: string,
    message: string,
    upstreamStatus?: number,
    details?: Record<string, unknown>,
  ) {
    super(
      'UPSTREAM_ADAPTER_ERROR',
      `${provider}: ${message}`,
      502,
      {
        provider,
        ...(upstreamStatus !== undefined ? { upstreamStatus } : {}),
        ...(details ?? {}),
      },
    );
    this.provider = provider;
    this.upstreamStatus = upstreamStatus;
  }
}

export class NotImplementedInCurrentPhaseError extends AppError {
  constructor(feature: string) {
    super(
      'NOT_IMPLEMENTED_IN_PHASE',
      `${feature} is scheduled for a later phase and is not active in the current runtime mode`,
      501,
      { feature },
    );
  }
}

export function formatErrorResponse(
  err: unknown,
  isProduction: boolean,
): { statusCode: number; body: ErrorResponseBody } {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      body: {
        error: {
          code: err.code,
          message: err.message,
          ...(!isProduction && err.details ? { details: err.details } : {}),
        },
      },
    };
  }

  const message =
    err instanceof Error && !isProduction
      ? err.message
      : 'Internal server error';

  return {
    statusCode: 500,
    body: {
      error: {
        code: 'INTERNAL_ERROR',
        message,
      },
    },
  };
}
