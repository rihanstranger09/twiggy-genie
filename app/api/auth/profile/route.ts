import { z } from "zod";
import { NextResponse } from "next/server";
import { normalizeAllergens, publicUser, requireUser } from "@/lib/auth";
import { canonicalCity, cityCoords } from "@/lib/cities";
import { prisma } from "@/lib/db";
import { fail } from "@/lib/errors";
import { jsonError, readJson } from "@/lib/http";
import { dietSchema } from "@/lib/schemas";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";

const patchSchema = z.object({
  diet: dietSchema.optional(),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  budget: z.number().int().positive().max(1_000_000).nullable().optional(),
  address_line: z.string().trim().min(3).max(240).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
}).strict();

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return NextResponse.json({ user: publicUser(user) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    const input = parseData(patchSchema, await readJson(request));
    if ((input.lat === undefined) !== (input.lng === undefined)) {
      fail("INVALID_COORDINATES", "Provide both lat and lng, or neither.");
    }
    const city = input.city ? canonicalCity(input.city) : user.city;
    const coords = input.lat !== undefined && input.lng !== undefined
      ? { lat: input.lat, lng: input.lng }
      : input.city
        ? cityCoords(city)
        : { lat: user.lat, lng: user.lng };
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        ...(input.diet ? { diet: input.diet } : {}),
        ...(input.allergens ? { allergens: normalizeAllergens(input.allergens).join(",") } : {}),
        ...(input.city ? { city } : {}),
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        ...(input.address_line ? { addressLine: input.address_line } : {}),
        lat: coords.lat,
        lng: coords.lng,
      },
    });
    // Profile changes invalidate outstanding purchase confirmations.
    await prisma.confirmation.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return NextResponse.json({ user: publicUser(updated) });
  } catch (error) {
    return jsonError(error);
  }
}
