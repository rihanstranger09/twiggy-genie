import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { advanceOrderForUser } from "@/lib/commerce";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

/** Demo-only single-step lifecycle advance; automatic tracking also works. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    return NextResponse.json(await advanceOrderForUser(user, id));
  } catch (error) {
    return jsonError(error);
  }
}
