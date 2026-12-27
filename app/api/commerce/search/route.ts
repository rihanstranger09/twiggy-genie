import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { searchRestaurants } from "@/lib/commerce";
import { jsonError } from "@/lib/http";
import { restQuery } from "@/lib/rest";
import { searchInputSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    const input = parseData(searchInputSchema, restQuery(new URL(request.url).searchParams));
    return NextResponse.json(await searchRestaurants(user, input));
  } catch (error) {
    return jsonError(error);
  }
}
