import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getMenu } from "@/lib/commerce";
import { jsonError } from "@/lib/http";
import { restQuery } from "@/lib/rest";
import { menuInputSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const input = parseData(menuInputSchema, { ...restQuery(new URL(request.url).searchParams), restaurant_id: id });
    return NextResponse.json(await getMenu(user, input));
  } catch (error) {
    return jsonError(error);
  }
}
