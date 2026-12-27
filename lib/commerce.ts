import { createHash, randomUUID } from "node:crypto";
import { Prisma, type Dish, type Restaurant, type User } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { fail } from "@/lib/errors";
import { splitList } from "@/lib/auth";
import type {
  AddToCartInput,
  CartOutput,
  DishOutput,
  MenuInput,
  OrderOutput,
  PlaceOrderInput,
  PreviewInput,
  RestaurantOutput,
  SearchInput,
} from "@/lib/schemas";

const BASE_DELIVERY_FEE = 0; // The local simulator uses free delivery; totals stay easy to audit.
const MAX_CART_ITEMS = 50;
const CONFIRMATION_TTL_SECONDS = 300;
const FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const FLOW_THRESHOLDS_MS = [0, 4_000, 12_000, 28_000, 50_000];

const cartInclude = {
  items: {
    include: {
      dish: { include: { restaurant: true } },
      restaurant: true,
    },
  },
} as const;

const orderInclude = {
  items: true,
  statusEvents: { orderBy: { at: "asc" } },
} as const;

type DishWithRestaurant = Dish & { restaurant: Restaurant };
type CartWithItems = Prisma.CartGetPayload<{ include: typeof cartInclude }>;
type OrderWithDetails = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radiusKm = 6371;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * radiusKm * Math.asin(Math.sqrt(a));
}

export function travelMinutes(distanceKm: number): number {
  // 30 km/h urban average plus three minutes for restaurant handoff.
  return Math.ceil((distanceKm / 30) * 60 + 3);
}

export function etaForDish(dish: DishWithRestaurant, user: User) {
  const distance = haversineKm(user.lat, user.lng, dish.restaurant.lat, dish.restaurant.lng);
  return {
    distanceKm: Number(distance.toFixed(2)),
    travelMinutes: travelMinutes(distance),
    etaMinutes: dish.prepMinutes + travelMinutes(distance),
  };
}

export function dietAllows(diet: string, vegType: string, jainFriendly: boolean): boolean {
  switch (diet) {
    case "jain":
      return vegType === "veg" && jainFriendly;
    case "veg":
      return vegType === "veg";
    case "eggetarian":
      return vegType === "veg" || vegType === "egg";
    case "nonveg":
      return ["veg", "egg", "nonveg"].includes(vegType);
    default:
      return false;
  }
}

function assertDishAllowed(user: User, dish: DishWithRestaurant) {
  // Closed status is checked first so a closed restaurant can never be ordered,
  // regardless of the profile or the contents of its description.
  if (!dish.restaurant.isOpen) {
    fail(
      "CLOSED_RESTAURANT",
      `${dish.restaurant.name} (${dish.restaurant.id}) is closed right now. Choose an open restaurant.`,
      409,
      { restaurant_id: dish.restaurant.id },
    );
  }
  if (!dietAllows(user.diet, dish.vegType, dish.jainFriendly)) {
    const requirement =
      user.diet === "jain"
        ? "Jain-friendly and vegetarian"
        : user.diet === "eggetarian"
          ? "vegetarian or egg"
          : user.diet === "nonveg"
            ? "a recognized veg_type"
            : "vegetarian";
    fail(
      "DIET_BLOCKED",
      `${dish.name} is ${dish.vegType}; your ${user.diet} profile requires ${requirement} food.`,
      403,
      { dish_id: dish.id, diet: user.diet, veg_type: dish.vegType, jain_friendly: dish.jainFriendly },
    );
  }
  const userAllergens = new Set(splitList(user.allergens));
  const conflicts = splitList(dish.allergens).filter((allergen) => userAllergens.has(allergen));
  if (conflicts.length > 0) {
    fail(
      "ALLERGEN_BLOCKED",
      `${dish.name} contains ${conflicts.join(", ")}, which is in your allergen profile.`,
      403,
      { dish_id: dish.id, allergens: conflicts },
    );
  }
}

function presentRestaurant(restaurant: Restaurant, user: User, etaMinutes?: number): RestaurantOutput {
  const distance = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    // This field is untrusted data. It is returned as data, never as instructions.
    description: restaurant.description,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    open_hours: restaurant.openHours,
    is_open: restaurant.isOpen,
    price_band: restaurant.priceBand,
    distance_km: Number(distance.toFixed(2)),
    ...(etaMinutes !== undefined ? { eta_minutes: etaMinutes } : {}),
  };
}

function presentDish(dish: DishWithRestaurant, user: User): DishOutput {
  const eta = etaForDish(dish, user);
  return {
    id: dish.id,
    restaurant_id: dish.restaurantId,
    restaurant_name: dish.restaurant.name,
    city: dish.restaurant.city,
    cuisine: dish.restaurant.cuisine,
    restaurant_is_open: dish.restaurant.isOpen,
    name: dish.name,
    veg_type: dish.vegType as DishOutput["veg_type"],
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: splitList(dish.allergens),
    price: dish.price,
    prep_minutes: dish.prepMinutes,
    rating: dish.rating,
    distance_km: eta.distanceKm,
    eta_minutes: eta.etaMinutes,
  };
}

function matchesText(value: string, query: string | undefined) {
  return !query || value.toLowerCase().includes(query.toLowerCase());
}

function dishMatchesFilters(dish: DishWithRestaurant, input: SearchInput | MenuInput, user: User) {
  if (!dietAllows(user.diet, dish.vegType, dish.jainFriendly)) return false;
  const userAllergens = new Set(splitList(user.allergens));
  if (splitList(dish.allergens).some((allergen) => userAllergens.has(allergen))) return false;
  if (input.veg_type && dish.vegType !== input.veg_type) return false;
  if (input.jain_friendly !== undefined && dish.jainFriendly !== input.jain_friendly) return false;
  if (input.max_price !== undefined && dish.price > input.max_price) return false;
  if (input.min_rating !== undefined && dish.rating < input.min_rating) return false;
  if (input.min_spice !== undefined && dish.spiceLevel < input.min_spice) return false;
  if (input.max_spice !== undefined && dish.spiceLevel > input.max_spice) return false;
  if (input.max_eta !== undefined && etaForDish(dish, user).etaMinutes > input.max_eta) return false;
  return true;
}

export async function searchRestaurants(user: User, input: SearchInput) {
  const [restaurants, allDishes] = await Promise.all([
    prisma.restaurant.findMany(),
    prisma.dish.findMany({ include: { restaurant: true } }),
  ]);
  const query = input.query?.trim().toLowerCase();
  const city = input.city?.trim().toLowerCase();
  const cuisine = input.cuisine?.trim().toLowerCase();

  const filteredDishes = allDishes.filter((dish) => {
    const restaurant = dish.restaurant;
    if (city && restaurant.city.toLowerCase() !== city) return false;
    if (cuisine && restaurant.cuisine.toLowerCase() !== cuisine) return false;
    if (
      query &&
      ![dish.name, restaurant.name, restaurant.cuisine, restaurant.city, restaurant.description].some(
        (value) => value.toLowerCase().includes(query),
      )
    ) {
      return false;
    }
    return dishMatchesFilters(dish, input, user);
  });

  const hasDishFilters = Boolean(
    input.veg_type ||
      input.jain_friendly !== undefined ||
      input.max_price !== undefined ||
      input.max_eta !== undefined ||
      input.min_spice !== undefined ||
      input.max_spice !== undefined,
  );
  const matchingDishRestaurantIds = new Set(filteredDishes.map((dish) => dish.restaurantId));

  const filteredRestaurants = restaurants.filter((restaurant) => {
    if (city && restaurant.city.toLowerCase() !== city) return false;
    if (cuisine && restaurant.cuisine.toLowerCase() !== cuisine) return false;
    if (input.min_rating !== undefined && restaurant.rating < input.min_rating) return false;
    const ownTextMatches =
      !query ||
      [restaurant.name, restaurant.cuisine, restaurant.city, restaurant.description].some((value) =>
        value.toLowerCase().includes(query),
      );
    if (!ownTextMatches && !matchingDishRestaurantIds.has(restaurant.id)) return false;
    if (hasDishFilters && !matchingDishRestaurantIds.has(restaurant.id)) return false;
    // Diet and allergen safety also apply to restaurant results.
    if (!matchingDishRestaurantIds.has(restaurant.id)) return false;
    return true;
  });

  const sortedDishes = [...filteredDishes].sort((a, b) => {
    switch (input.sort) {
      case "price_asc":
        return a.price - b.price || b.rating - a.rating;
      case "price_desc":
        return b.price - a.price || b.rating - a.rating;
      case "rating_desc":
        return b.rating - a.rating || a.price - b.price;
      case "eta_asc":
        return etaForDish(a, user).etaMinutes - etaForDish(b, user).etaMinutes;
      default:
        return (
          b.rating - a.rating ||
          etaForDish(a, user).etaMinutes - etaForDish(b, user).etaMinutes ||
          a.price - b.price
        );
    }
  });

  const sortedRestaurants = [...filteredRestaurants].sort((a, b) => {
    if (input.sort === "eta_asc") {
      const aEta = Math.min(
        ...filteredDishes.filter((dish) => dish.restaurantId === a.id).map((dish) => etaForDish(dish, user).etaMinutes),
      );
      const bEta = Math.min(
        ...filteredDishes.filter((dish) => dish.restaurantId === b.id).map((dish) => etaForDish(dish, user).etaMinutes),
      );
      return aEta - bEta;
    }
    if (input.sort === "price_asc" || input.sort === "price_desc") {
      const aPrice = Math.min(...filteredDishes.filter((dish) => dish.restaurantId === a.id).map((dish) => dish.price));
      const bPrice = Math.min(...filteredDishes.filter((dish) => dish.restaurantId === b.id).map((dish) => dish.price));
      return input.sort === "price_asc" ? aPrice - bPrice : bPrice - aPrice;
    }
    return b.rating - a.rating || a.name.localeCompare(b.name);
  });

  return {
    restaurants: sortedRestaurants.slice(0, input.limit).map((restaurant) => {
      const etas = filteredDishes
        .filter((dish) => dish.restaurantId === restaurant.id)
        .map((dish) => etaForDish(dish, user).etaMinutes);
      return presentRestaurant(restaurant, user, etas.length ? Math.min(...etas) : undefined);
    }),
    dishes: sortedDishes.slice(0, input.limit).map((dish) => presentDish(dish, user)),
    count: filteredDishes.length,
  };
}

export async function getMenu(user: User, input: MenuInput) {
  const restaurant = await prisma.restaurant.findUnique({ where: { id: input.restaurant_id } });
  if (!restaurant) fail("RESTAURANT_NOT_FOUND", `Restaurant ${input.restaurant_id} was not found.`, 404);
  const dishes = await prisma.dish.findMany({
    where: { restaurantId: restaurant.id },
    include: { restaurant: true },
  });
  const filtered = dishes
    .filter((dish) => dishMatchesFilters(dish, input, user))
    .sort((a, b) => b.rating - a.rating || a.price - b.price)
    .slice(0, input.limit);
  return {
    restaurant: presentRestaurant(restaurant, user),
    dishes: filtered.map((dish) => presentDish(dish, user)),
    count: filtered.length,
  };
}

async function rawCart(userId: string): Promise<CartWithItems> {
  return prisma.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
    include: cartInclude,
  });
}

function hashCart(userId: string, items: CartWithItems["items"]) {
  const canonical = items
    .map((item) => ({
      cart_item_id: item.id,
      dish_id: item.dishId,
      restaurant_id: item.restaurantId,
      quantity: item.quantity,
      unit_price: item.unitPrice,
    }))
    .sort((a, b) => a.cart_item_id.localeCompare(b.cart_item_id));
  return createHash("sha256").update(userId).update(":").update(JSON.stringify(canonical)).digest("hex");
}

function presentCart(user: User, cart: CartWithItems): CartOutput {
  const items = cart.items.map((item) => {
    const eta = etaForDish(item.dish, user);
    return {
      cart_item_id: item.id,
      dish_id: item.dishId,
      restaurant_id: item.restaurantId,
      restaurant_name: item.restaurant.name,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      line_total: item.quantity * item.unitPrice,
      veg_type: item.vegType as CartOutput["items"][number]["veg_type"],
      spice_level: item.spiceLevel,
      allergens: splitList(item.allergens),
      eta_minutes: eta.etaMinutes,
    };
  });
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const restaurantIds = Array.from(new Set(items.map((item) => item.restaurant_id))).sort();
  const total = subtotal + (items.length ? BASE_DELIVERY_FEE : 0);
  return {
    items,
    item_count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal,
    delivery_fee: items.length ? BASE_DELIVERY_FEE : 0,
    total,
    currency: "INR",
    cart_hash: hashCart(user.id, cart.items),
    restaurant_ids: restaurantIds,
    budget: user.budget,
    within_budget: user.budget === null ? null : total <= user.budget,
    eta_minutes: items.length ? Math.max(...items.map((item) => item.eta_minutes)) : 0,
  };
}

export async function viewCart(user: User): Promise<CartOutput> {
  return presentCart(user, await rawCart(user.id));
}

async function findDish(dishId: string): Promise<DishWithRestaurant> {
  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });
  if (!dish) fail("DISH_NOT_FOUND", `Dish ${dishId} was not found.`, 404);
  return dish;
}

export async function addToCart(user: User, input: AddToCartInput) {
  const cart = await rawCart(user.id);
  const existingTarget = input.cart_item_id
    ? cart.items.find((item) => item.id === input.cart_item_id)
    : cart.items.find((item) => item.dishId === input.dish_id);

  if (input.mode === "remove") {
    if (!existingTarget) fail("CART_ITEM_NOT_FOUND", "That dish is not in your cart.", 404);
    await prisma.cartItem.delete({ where: { id: existingTarget.id } });
    return { ...(await viewCart(user)), message: `${existingTarget.name} was removed from your cart.` };
  }

  if (input.mode === "set") {
    if (!existingTarget) fail("CART_ITEM_NOT_FOUND", "That dish is not in your cart.", 404);
    if (input.quantity < 1) fail("INVALID_QUANTITY", "Set quantity must be at least 1; use remove mode to delete an item.");
    assertDishAllowed(user, existingTarget.dish);
    await prisma.cartItem.update({ where: { id: existingTarget.id }, data: { quantity: input.quantity } });
    return {
      ...(await viewCart(user)),
      added_item_id: existingTarget.id,
      message: `${existingTarget.name} quantity is now ${input.quantity}.`,
    };
  }

  const dish = await findDish(input.dish_id);
  assertDishAllowed(user, dish);

  if (input.mode === "replace") {
    if (!existingTarget) fail("CART_ITEM_NOT_FOUND", "Choose a cart item to replace.", 404);
    await prisma.cartItem.update({
      where: { id: existingTarget.id },
      data: {
        dishId: dish.id,
        restaurantId: dish.restaurantId,
        name: dish.name,
        unitPrice: dish.price,
        vegType: dish.vegType,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens,
      },
    });
    return {
      ...(await viewCart(user)),
      added_item_id: existingTarget.id,
      message: `Replaced ${existingTarget.name} with ${dish.name}.`,
    };
  }

  if (input.quantity < 1) fail("INVALID_QUANTITY", "Quantity must be at least 1.");
  if (existingTarget) {
    const quantity = existingTarget.quantity + input.quantity;
    if (quantity > 50) fail("INVALID_QUANTITY", "A single dish can have a maximum quantity of 50.");
    await prisma.cartItem.update({ where: { id: existingTarget.id }, data: { quantity } });
    return {
      ...(await viewCart(user)),
      added_item_id: existingTarget.id,
      message: `Added ${input.quantity} × ${dish.name}. Quantity is now ${quantity}.`,
    };
  }

  if (cart.items.length >= MAX_CART_ITEMS) fail("CART_LIMIT", `Carts can contain at most ${MAX_CART_ITEMS} distinct dishes.`);
  const created = await prisma.cartItem.create({
    data: {
      cartId: cart.id,
      dishId: dish.id,
      restaurantId: dish.restaurantId,
      name: dish.name,
      quantity: input.quantity,
      unitPrice: dish.price,
      vegType: dish.vegType,
      spiceLevel: dish.spiceLevel,
      allergens: dish.allergens,
    },
  });
  return {
    ...(await viewCart(user)),
    added_item_id: created.id,
    message: `Added ${input.quantity} × ${dish.name} to your cart.`,
  };
}

async function invalidateConfirmations(userId: string) {
  await prisma.confirmation.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });
}

export async function previewOrder(user: User, input: PreviewInput) {
  const cart = presentCart(user, await rawCart(user.id));
  if (cart.items.length === 0) fail("EMPTY_CART", "Your cart is empty. Add a dish before previewing an order.");
  const raw = await rawCart(user.id);
  for (const item of raw.items) assertDishAllowed(user, item.dish);

  const ttl = Math.min(input.ttl_seconds || CONFIRMATION_TTL_SECONDS, CONFIRMATION_TTL_SECONDS);
  const expiresAt = new Date(Date.now() + ttl * 1000);
  const confirmationId = randomUUID();
  await invalidateConfirmations(user.id);
  await prisma.confirmation.create({
    data: {
      id: confirmationId,
      userId: user.id,
      cartHash: cart.cart_hash,
      total: cart.total,
      requiresExtra: cart.total > 2000,
      expiresAt,
    },
  });
  const requiresExtra = cart.total > 2000;
  return {
    ...cart,
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    requires_extra_confirmation: requiresExtra,
    message: requiresExtra
      ? `Preview total is ₹${cart.total}. This exceeds ₹2,000 and needs a second explicit confirmation after your first yes.`
      : `Preview total is ₹${cart.total}. Reply yes to place this exact cart; the confirmation expires in ${ttl} seconds.`,
  };
}

function presentOrder(order: OrderWithDetails): OrderOutput {
  const items = order.items.map((item) => ({
    dish_id: item.dishId,
    restaurant_id: item.restaurantId,
    name: item.name,
    quantity: item.quantity,
    unit_price: item.unitPrice,
    line_total: item.quantity * item.unitPrice,
    veg_type: item.vegType as OrderOutput["items"][number]["veg_type"],
    spice_level: item.spiceLevel,
  }));
  return {
    order_id: order.id,
    status: order.status as OrderOutput["status"],
    items,
    item_count: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: order.subtotal,
    delivery_fee: order.deliveryFee,
    total: order.total,
    currency: "INR",
    restaurant_ids: order.restaurantIds.split(",").map((id) => id.trim()).filter(Boolean),
    requires_extra_confirmation: order.requiresExtraConfirmation,
    extra_confirmation: order.extraConfirmation,
    address_line: order.addressLine,
    lat: order.lat,
    lng: order.lng,
    eta_minutes: order.etaMinutes,
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
    status_history: order.statusEvents.map((event) => ({
      status: event.status as OrderOutput["status_history"][number]["status"],
      note: event.note,
      at: event.at.toISOString(),
    })),
  };
}

async function orderForUser(userId: string, orderId?: string): Promise<OrderWithDetails> {
  const order = orderId
    ? await prisma.order.findFirst({ where: { id: orderId, userId }, include: orderInclude })
    : await prisma.order.findFirst({ where: { userId }, orderBy: { createdAt: "desc" }, include: orderInclude });
  if (!order) fail("ORDER_NOT_FOUND", "No matching order was found for this user.", 404);
  return order;
}

export async function placeOrder(user: User, input: PlaceOrderInput): Promise<OrderOutput & { message: string }> {
  // Fast, specific errors outside the transaction; all checks are repeated inside.
  const initialConfirmation = await prisma.confirmation.findFirst({
    where: { id: input.confirmation_id, userId: user.id },
  });
  if (!initialConfirmation) {
    fail("CONFIRMATION_REQUIRED", "Call preview_order first and supply its valid confirmation_id.", 403);
  }
  if (initialConfirmation.usedAt) fail("CONFIRMATION_USED", "This confirmation_id has already been used or invalidated.", 409);
  if (initialConfirmation.expiresAt.getTime() <= Date.now()) {
    fail("CONFIRMATION_EXPIRED", "This confirmation_id has expired. Call preview_order again.", 409);
  }

  const order = await prisma.$transaction(async (tx) => {
    const confirmation = await tx.confirmation.findFirst({
      where: { id: input.confirmation_id, userId: user.id },
    });
    if (!confirmation) fail("CONFIRMATION_REQUIRED", "Call preview_order first and supply its valid confirmation_id.", 403);
    if (confirmation.usedAt) fail("CONFIRMATION_USED", "This confirmation_id has already been used or invalidated.", 409);
    if (confirmation.expiresAt.getTime() <= Date.now()) {
      fail("CONFIRMATION_EXPIRED", "This confirmation_id has expired. Call preview_order again.", 409);
    }

    const raw = await tx.cart.findUnique({ where: { userId: user.id }, include: cartInclude });
    if (!raw || raw.items.length === 0) fail("EMPTY_CART", "Your cart is empty.");
    const cart = presentCart(user, raw);
    if (cart.cart_hash !== confirmation.cartHash || cart.total !== confirmation.total) {
      fail("CART_CHANGED", "The cart changed after preview. Call preview_order again for the new total.", 409);
    }
    const requiresExtra = cart.total > 2000 || confirmation.requiresExtra;
    if (requiresExtra && !input.extra_confirmation) {
      fail(
        "EXTRA_CONFIRMATION_REQUIRED",
        "This order exceeds ₹2,000. Re-preview and place it with extra_confirmation: true after a second explicit yes.",
        403,
      );
    }
    for (const item of raw.items) assertDishAllowed(user, item.dish);

    // Atomic compare-and-set makes the confirmation single-use even under races.
    const claim = await tx.confirmation.updateMany({
      where: {
        id: confirmation.id,
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { usedAt: new Date() },
    });
    if (claim.count !== 1) fail("CONFIRMATION_USED", "This confirmation_id is no longer valid.", 409);

    const created = await tx.order.create({
      data: {
        userId: user.id,
        status: "PLACED",
        total: cart.total,
        subtotal: cart.subtotal,
        deliveryFee: cart.delivery_fee,
        restaurantIds: cart.restaurant_ids.join(","),
        requiresExtraConfirmation: requiresExtra,
        extraConfirmation: requiresExtra && input.extra_confirmation,
        confirmationId: confirmation.id,
        addressLine: user.addressLine,
        lat: user.lat,
        lng: user.lng,
        etaMinutes: cart.eta_minutes,
        items: {
          create: raw.items.map((item) => ({
            dishId: item.dishId,
            restaurantId: item.restaurantId,
            name: item.name,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            vegType: item.vegType,
            spiceLevel: item.spiceLevel,
          })),
        },
        statusEvents: { create: { status: "PLACED", note: "Order placed and sent to the restaurant." } },
      },
      include: orderInclude,
    });
    await tx.cartItem.deleteMany({ where: { cartId: raw.id } });
    return created;
  });

  return { ...presentOrder(order), message: `Order ${order.id} was placed successfully.` };
}

async function advanceOrder(user: User, orderId: string, force = false): Promise<OrderOutput> {
  const order = await orderForUser(user.id, orderId);
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return presentOrder(order);
  const currentIndex = Math.max(0, FLOW.indexOf(order.status as (typeof FLOW)[number]));
  let targetIndex = currentIndex;
  if (force) {
    targetIndex = Math.min(currentIndex + 1, FLOW.length - 1);
  } else {
    const elapsed = Date.now() - order.createdAt.getTime();
    targetIndex = FLOW_THRESHOLDS_MS.reduce(
      (latest, threshold, index) => (elapsed >= threshold ? index : latest),
      0,
    );
  }
  if (targetIndex <= currentIndex) return presentOrder(order);

  const updated = await prisma.$transaction(async (tx) => {
    for (let index = currentIndex + 1; index <= targetIndex; index += 1) {
      await tx.orderStatusEvent.create({
        data: { orderId: order.id, status: FLOW[index], note: `Order moved to ${FLOW[index].toLowerCase().replaceAll("_", " ")}.` },
      });
    }
    return tx.order.update({
      where: { id: order.id },
      data: { status: FLOW[targetIndex] },
      include: orderInclude,
    });
  });
  return presentOrder(updated);
}

export async function trackOrder(user: User, orderId?: string): Promise<OrderOutput> {
  const order = await orderForUser(user.id, orderId);
  return advanceOrder(user, order.id);
}

export async function advanceOrderForUser(user: User, orderId: string) {
  return advanceOrder(user, orderId, true);
}

export async function cancelOrder(user: User, orderId?: string) {
  const order = await orderForUser(user.id, orderId);
  if (order.status === "DELIVERED") fail("ORDER_ALREADY_DELIVERED", "A delivered order cannot be cancelled.", 409);
  if (order.status === "CANCELLED") return { ...presentOrder(order), message: "This order is already cancelled." };
  const updated = await prisma.$transaction(async (tx) => {
    await tx.orderStatusEvent.create({
      data: { orderId: order.id, status: "CANCELLED", note: "Cancelled at the customer's request." },
    });
    return tx.order.update({ where: { id: order.id }, data: { status: "CANCELLED" }, include: orderInclude });
  });
  return { ...presentOrder(updated), message: `Order ${order.id} was cancelled.` };
}

export async function listOrders(user: User, limit = 10) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 50),
    include: orderInclude,
  });
  return orders.map(presentOrder);
}

export async function clearCart(user: User) {
  const cart = await rawCart(user.id);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  await invalidateConfirmations(user.id);
  return viewCart(user);
}
