import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { previewOrder } from "@/lib/commerce";
import { jsonError, readJson } from "@/lib/http";
import { previewInputSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const input = parseData(previewInputSchema, await readJson(request));
    return NextResponse.json(await previewOrder(user, input), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
