import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createToken } from "@/lib/auth";
import { canonicalCity, cityCoords } from "@/lib/cities";
import { prisma } from "@/lib/db";
import { jsonError, readJson } from "@/lib/http";
import { profileInputSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const input = parseData(profileInputSchema, await readJson(request));
    const city = canonicalCity(input.city);
    const coords = cityCoords(city);
    const suffix = randomUUID().slice(0, 8);
    const user = await prisma.user.create({
      data: {
        email: null,
        displayName: `Eval guest ${suffix}`,
        diet: input.diet,
        allergens: input.allergens.join(","),
        city,
        budget: input.budget ?? null,
        addressLine: `${suffix} Eval Street, ${city}`,
        lat: coords.lat,
        lng: coords.lng,
        carts: { create: {} },
      },
    });
    const token = await createToken(user.id, "eval", null);
    return NextResponse.json({ token }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
