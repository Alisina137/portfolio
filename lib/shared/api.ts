export type ErrorCode =
  | 'INVALID_INPUT' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND'
  | 'CONFLICT' | 'EXPIRED' | 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA'
  | 'RATE_LIMITED' | 'UNAVAILABLE' | 'INTERNAL_ERROR';
export type ApiSuccess<T> = {data: T; requestId: string; asOf: string; version?: string | number};
export type ApiFailure = {code: ErrorCode; messageKey: string; requestId: string; fieldErrors?: Record<string,string>; retryAfter?: number};
export type ApiResult<T> = ApiSuccess<T> | ApiFailure;
export function isSuccess<T>(value: ApiResult<T>): value is ApiSuccess<T> { return Object.hasOwn(value, 'data'); }
