import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { jsonError, bearerToken } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireUser(request);
    await prisma.token.delete({ where: { token: bearerToken(request)! } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
