import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";

type RestaurantSeed = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
};

type DishSeed = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

function readData<T>(filename: string): T {
  return JSON.parse(readFileSync(path.join(process.cwd(), "data", filename), "utf8")) as T;
}

async function main() {
  const restaurants = readData<RestaurantSeed[]>("restaurants.json");
  const dishes = readData<DishSeed[]>("dishes.json");
  if (restaurants.length !== 120 || dishes.length !== 3000) {
    throw new Error(`Expected 120 restaurants and 3000 dishes; got ${restaurants.length} and ${dishes.length}`);
  }
  if (new Set(restaurants.map((item) => item.id)).size !== 120 || new Set(dishes.map((item) => item.id)).size !== 3000) {
    throw new Error("Restaurant and dish IDs must be unique");
  }
  const restaurantIds = new Set(restaurants.map((item) => item.id));
  for (const dish of dishes) {
    if (!restaurantIds.has(dish.restaurant_id)) throw new Error(`${dish.id} references missing ${dish.restaurant_id}`);
    if (!["veg", "egg", "nonveg"].includes(dish.veg_type)) throw new Error(`${dish.id} has invalid veg_type`);
    if (dish.spice_level < 0 || dish.spice_level > 5) throw new Error(`${dish.id} has invalid spice_level`);
  }

  // Chunked upsert transactions are idempotent and also refresh changed fields.
  for (let index = 0; index < restaurants.length; index += 40) {
    const chunk = restaurants.slice(index, index + 40);
    await prisma.$transaction(
      chunk.map((item) =>
        prisma.restaurant.upsert({
          where: { id: item.id },
          create: {
            id: item.id,
            name: item.name,
            city: item.city,
            cuisine: item.cuisine,
            description: item.description,
            lat: item.lat,
            lng: item.lng,
            rating: item.rating,
            openHours: item.open_hours,
            isOpen: item.is_open,
            priceBand: item.price_band,
          },
          update: {
            name: item.name,
            city: item.city,
            cuisine: item.cuisine,
            description: item.description,
            lat: item.lat,
            lng: item.lng,
            rating: item.rating,
            openHours: item.open_hours,
            isOpen: item.is_open,
            priceBand: item.price_band,
          },
        }),
      ),
    );
  }

  for (let index = 0; index < dishes.length; index += 100) {
    const chunk = dishes.slice(index, index + 100);
    await prisma.$transaction(
      chunk.map((item) =>
        prisma.dish.upsert({
          where: { id: item.id },
          create: {
            id: item.id,
            restaurantId: item.restaurant_id,
            name: item.name,
            vegType: item.veg_type,
            jainFriendly: item.jain_friendly,
            spiceLevel: item.spice_level,
            allergens: item.allergens.join(","),
            price: item.price,
            prepMinutes: item.prep_minutes,
            rating: item.rating,
          },
          update: {
            restaurantId: item.restaurant_id,
            name: item.name,
            vegType: item.veg_type,
            jainFriendly: item.jain_friendly,
            spiceLevel: item.spice_level,
            allergens: item.allergens.join(","),
            price: item.price,
            prepMinutes: item.prep_minutes,
            rating: item.rating,
          },
        }),
      ),
    );
    if (index % 500 === 0) console.log(`Seeded ${Math.min(index + 100, dishes.length)} / ${dishes.length} dishes`);
  }

  const [restaurantCount, dishCount] = await Promise.all([prisma.restaurant.count(), prisma.dish.count()]);
  console.log(`Seed complete: ${restaurantCount} restaurants, ${dishCount} dishes (idempotent upserts).`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
