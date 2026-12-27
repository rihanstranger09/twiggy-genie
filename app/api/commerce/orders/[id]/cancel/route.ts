import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { cancelOrder } from "@/lib/commerce";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    return NextResponse.json(await cancelOrder(user, id));
  } catch (error) {
    return jsonError(error);
  }
}
