export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function fail(code: string, message: string, status = 400, details?: unknown): never {
  throw new AppError(code, message, status, details);
}

export function asAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  console.error("Unexpected application error", error);
  return new AppError("INTERNAL_ERROR", "Something went wrong. Please try again.", 500);
}
