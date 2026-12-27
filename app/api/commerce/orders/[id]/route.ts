import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { cancelOrder, trackOrder } from "@/lib/commerce";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    return NextResponse.json(await trackOrder(user, id));
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    return NextResponse.json(await cancelOrder(user, id));
  } catch (error) {
    return jsonError(error);
  }
}
