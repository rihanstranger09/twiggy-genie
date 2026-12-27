import { z } from "zod";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { createToken, publicUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { fail } from "@/lib/errors";
import { jsonError, readJson } from "@/lib/http";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";

const loginSchema = z.object({
  email: z.string().trim().email().max(160).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(72),
});

export async function POST(request: Request) {
  try {
    const input = parseData(loginSchema, await readJson(request));
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    if (!user?.passwordHash || !(await bcrypt.compare(input.password, user.passwordHash))) {
      fail("INVALID_CREDENTIALS", "Email or password is incorrect.", 401);
    }
    const token = await createToken(user.id, "session", new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
    return NextResponse.json({ token, user: publicUser(user) });
  } catch (error) {
    return jsonError(error);
  }
}
