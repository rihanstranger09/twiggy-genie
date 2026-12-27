import { randomBytes } from "node:crypto";
import type { User } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { fail } from "@/lib/errors";
import { bearerToken } from "@/lib/http";

export type PublicUser = {
  id: string;
  email: string | null;
  display_name: string | null;
  diet: string;
  allergens: string[];
  city: string;
  budget: number | null;
  address_line: string;
  lat: number;
  lng: number;
};

export function splitList(value: string | null | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function normalizeAllergens(values: string[] | undefined): string[] {
  return Array.from(
    new Set(
      (values ?? [])
        .flatMap((value) => value.split(","))
        .map((value) => value.trim().toLowerCase().replace(/\s+/g, "_"))
        .filter(Boolean),
    ),
  );
}

export function publicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    display_name: user.displayName,
    diet: user.diet,
    allergens: splitList(user.allergens),
    city: user.city,
    budget: user.budget,
    address_line: user.addressLine,
    lat: user.lat,
    lng: user.lng,
  };
}

export async function createToken(userId: string, label = "session", expiresAt: Date | null = null) {
  const token = randomBytes(32).toString("base64url");
  await prisma.token.create({ data: { token, userId, label, expiresAt } });
  return token;
}

export async function userForToken(token: string): Promise<User | null> {
  const record = await prisma.token.findUnique({
    where: { token },
    include: { user: true },
  });
  if (!record) return null;
  if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) return null;
  // This is deliberately scoped to the presented token; no global auth state.
  await prisma.token.update({ where: { token }, data: { lastUsedAt: new Date() } });
  return record.user;
}

export async function requireUser(request: Request): Promise<User> {
  const token = bearerToken(request);
  if (!token) fail("UNAUTHORIZED", "Provide Authorization: Bearer <token>.", 401);
  const user = await userForToken(token);
  if (!user) fail("UNAUTHORIZED", "The bearer token is invalid or expired.", 401);
  return user;
}
