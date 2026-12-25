export interface PageMeta {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  unread_count?: number;
  [key: string]: unknown;
}

export interface ApiEnvelope<T> {
  data: T;
  meta?: Record<string, unknown>;
  request_id: string;
}

export interface PagedEnvelope<T> {
  data: T[];
  meta: PageMeta;
  request_id: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
  request_id?: string;
}

export type ApiErrorKind = 'offline' | 'auth' | 'forbidden' | 'not_found' | 'conflict' | 'validation' | 'rate_limited' | 'http';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: Record<string, unknown>;
  readonly isOffline: boolean;

  constructor(params: {
    message: string;
    kind: ApiErrorKind;
    status: number;
    code: string;
    requestId?: string;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.kind = params.kind;
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.details = params.details;
    this.isOffline = params.kind === 'offline';
  }
}

export interface ApiResult<T> {
  data: T;
  meta?: Record<string, unknown>;
  requestId: string;
}

export interface PagedResult<T> {
  data: T[];
  meta: PageMeta;
  requestId: string;
}
