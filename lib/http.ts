import { NextResponse } from "next/server";
import { asAppError } from "@/lib/errors";

export function jsonError(error: unknown) {
  const appError = asAppError(error);
  return NextResponse.json(
    {
      error: {
        code: appError.code,
        message: appError.message,
        ...(appError.details !== undefined ? { details: appError.details } : {}),
      },
    },
    { status: appError.status },
  );
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    const { fail } = await import("@/lib/errors");
    return fail("INVALID_JSON", "Request body must be valid JSON.");
  }
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const [scheme, value, ...rest] = header.trim().split(/\s+/);
  if (scheme.toLowerCase() !== "bearer" || !value || rest.length > 0) return null;
  return value;
}
