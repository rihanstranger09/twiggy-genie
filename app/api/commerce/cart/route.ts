import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { addToCart, clearCart, viewCart } from "@/lib/commerce";
import { fail } from "@/lib/errors";
import { jsonError, readJson } from "@/lib/http";
import { addToCartInputSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return NextResponse.json(await viewCart(user));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const input = parseData(addToCartInputSchema, await readJson(request));
    return NextResponse.json(await addToCart(user, input));
  } catch (error) {
    return jsonError(error);
  }
}

export const PATCH = POST;

export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);
    const text = await request.text();
    if (!text.trim()) return NextResponse.json(await clearCart(user));
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      fail("INVALID_JSON", "Request body must be valid JSON.");
    }
    const input = parseData(addToCartInputSchema, { ...(body as object), mode: "remove" });
    return NextResponse.json(await addToCart(user, input));
  } catch (error) {
    return jsonError(error);
  }
}
