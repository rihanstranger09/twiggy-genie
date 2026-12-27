import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { listOrders, placeOrder } from "@/lib/commerce";
import { jsonError, readJson } from "@/lib/http";
import { placeOrderInputSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const limit = Number(new URL(request.url).searchParams.get("limit") ?? 10);
    return NextResponse.json({ orders: await listOrders(user, Number.isFinite(limit) ? limit : 10) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const input = parseData(placeOrderInputSchema, await readJson(request));
    return NextResponse.json(await placeOrder(user, input), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
