import { z } from "zod";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { createToken, normalizeAllergens, publicUser } from "@/lib/auth";
import { canonicalCity, cityCoords } from "@/lib/cities";
import { prisma } from "@/lib/db";
import { fail } from "@/lib/errors";
import { jsonError, readJson } from "@/lib/http";
import { dietSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";

const signupSchema = z.object({
  email: z.string().trim().email().max(160).transform((value) => value.toLowerCase()),
  password: z.string().min(8).max(72),
  display_name: z.string().trim().min(1).max(80).optional(),
  diet: dietSchema.default("veg"),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  city: z.string().trim().min(2).max(80).default("Bengaluru"),
  budget: z.number().int().positive().max(1_000_000).optional(),
  address_line: z.string().trim().min(3).max(240).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export async function POST(request: Request) {
  try {
    const input = parseData(signupSchema, await readJson(request));
    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) fail("EMAIL_EXISTS", "An account with this email already exists.", 409);
    if ((input.lat === undefined) !== (input.lng === undefined)) {
      fail("INVALID_COORDINATES", "Provide both lat and lng, or neither.");
    }
    const city = canonicalCity(input.city);
    const coords = input.lat !== undefined && input.lng !== undefined ? { lat: input.lat, lng: input.lng } : cityCoords(city);
    const passwordHash = await bcrypt.hash(input.password, 10);
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        displayName: input.display_name ?? input.email.split("@")[0],
        diet: input.diet,
        allergens: normalizeAllergens(input.allergens).join(","),
        city,
        budget: input.budget ?? null,
        addressLine: input.address_line ?? `Default address, ${city}`,
        lat: coords.lat,
        lng: coords.lng,
        carts: { create: {} },
      },
    });
    const token = await createToken(user.id, "session", new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
    return NextResponse.json({ token, user: publicUser(user) }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
