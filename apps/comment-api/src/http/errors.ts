export type ErrorCode =
  | "BAD_REQUEST"
  | "CONFLICT"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UNAUTHORIZED"
  | "BAD_GATEWAY"
  | "INTERNAL_SERVER_ERROR";

export type HttpErrorStatus = 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502;

export class HttpError extends Error {
  readonly status: HttpErrorStatus;
  readonly code: ErrorCode;

  constructor(
    status: HttpErrorStatus,
    code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export function createHttpError(
  status: HttpErrorStatus,
  code: ErrorCode,
  message: string,
) {
  return new HttpError(status, code, message);
}

export function errorToResponse(error: unknown) {
  if (error instanceof HttpError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
        },
      },
    } as const;
  }

  return {
    status: 500,
    body: {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "服务器内部错误",
      },
    },
  } as const;
}