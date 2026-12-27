import { z } from "zod";

export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export const vegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export const orderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);

const allergenSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((value) => value.toLowerCase().replace(/\s+/g, "_"));

export const profileInputSchema = z.object({
  diet: dietSchema,
  allergens: z.array(allergenSchema).max(20).default([]),
  city: z.string().trim().min(2).max(80),
  budget: z.number().int().positive().max(1_000_000).optional(),
});

export const searchInputSchema = z.object({
  query: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  veg_type: vegTypeSchema.optional(),
  jain_friendly: z.boolean().optional(),
  max_price: z.number().int().positive().max(100_000).optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta: z.number().int().positive().max(240).optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  sort: z.enum(["recommended", "price_asc", "price_desc", "rating_desc", "eta_asc"]).default("recommended"),
  limit: z.number().int().min(1).max(50).default(12),
});

export const menuInputSchema = z.object({
  restaurant_id: z.string().trim().regex(/^R\d{3}$/, "Use a restaurant ID like R001"),
  veg_type: vegTypeSchema.optional(),
  jain_friendly: z.boolean().optional(),
  max_price: z.number().int().positive().max(100_000).optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta: z.number().int().positive().max(240).optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export const addToCartInputSchema = z.object({
  dish_id: z.string().trim().regex(/^D\d{4}$/, "Use a dish ID like D0001"),
  quantity: z.number().int().min(0).max(50).default(1),
  mode: z.enum(["add", "set", "remove", "replace"]).default("add"),
  cart_item_id: z.string().trim().min(1).max(100).optional(),
});

export const previewInputSchema = z.object({
  // Clients may shorten the lifetime for testing, but never extend it past 5 min.
  ttl_seconds: z.number().int().min(1).max(300).default(300),
});

export const placeOrderInputSchema = z.object({
  confirmation_id: z.string().trim().min(1).max(100),
  extra_confirmation: z.boolean().default(false),
});

export const orderIdInputSchema = z.object({
  order_id: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().min(1).optional(),
  ),
}).strict();


export const restaurantOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int(),
  distance_km: z.number().optional(),
  eta_minutes: z.number().int().optional(),
});

export const dishOutputSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  restaurant_is_open: z.boolean(),
  name: z.string(),
  veg_type: vegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int(),
  prep_minutes: z.number().int(),
  rating: z.number(),
  distance_km: z.number(),
  eta_minutes: z.number().int(),
});

export const searchOutputSchema = z.object({
  restaurants: z.array(restaurantOutputSchema),
  dishes: z.array(dishOutputSchema),
  count: z.number().int(),
});

export const menuOutputSchema = z.object({
  restaurant: restaurantOutputSchema,
  dishes: z.array(dishOutputSchema),
  count: z.number().int(),
});

export const cartItemOutputSchema = z.object({
  cart_item_id: z.string(),
  dish_id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unit_price: z.number().int(),
  line_total: z.number().int(),
  veg_type: vegTypeSchema,
  spice_level: z.number().int(),
  allergens: z.array(z.string()),
  eta_minutes: z.number().int(),
});

export const cartOutputSchema = z.object({
  items: z.array(cartItemOutputSchema),
  item_count: z.number().int(),
  subtotal: z.number().int(),
  delivery_fee: z.number().int(),
  total: z.number().int(),
  currency: z.literal("INR"),
  cart_hash: z.string(),
  restaurant_ids: z.array(z.string()),
  budget: z.number().int().nullable().optional(),
  within_budget: z.boolean().nullable().optional(),
  eta_minutes: z.number().int(),
});

export const addToCartOutputSchema = cartOutputSchema.extend({
  added_item_id: z.string().optional(),
  message: z.string(),
});

export const previewOutputSchema = cartOutputSchema.extend({
  confirmation_id: z.string(),
  expires_at: z.string(),
  requires_extra_confirmation: z.boolean(),
  message: z.string(),
});

export const statusEventOutputSchema = z.object({
  status: orderStatusSchema,
  note: z.string(),
  at: z.string(),
});

export const orderItemOutputSchema = z.object({
  dish_id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unit_price: z.number().int(),
  line_total: z.number().int(),
  veg_type: vegTypeSchema,
  spice_level: z.number().int(),
});

export const orderOutputSchema = z.object({
  order_id: z.string(),
  status: orderStatusSchema,
  items: z.array(orderItemOutputSchema),
  item_count: z.number().int(),
  subtotal: z.number().int(),
  delivery_fee: z.number().int(),
  total: z.number().int(),
  currency: z.literal("INR"),
  restaurant_ids: z.array(z.string()),
  requires_extra_confirmation: z.boolean(),
  extra_confirmation: z.boolean(),
  address_line: z.string(),
  lat: z.number(),
  lng: z.number(),
  eta_minutes: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
  status_history: z.array(statusEventOutputSchema),
});

export const placeOrderOutputSchema = orderOutputSchema.extend({ message: z.string() });
export const trackOrderOutputSchema = orderOutputSchema;
export const cancelOrderOutputSchema = orderOutputSchema.extend({ message: z.string() });
export const viewCartOutputSchema = cartOutputSchema;

export type Diet = z.infer<typeof dietSchema>;
export type VegType = z.infer<typeof vegTypeSchema>;
export type ProfileInput = z.infer<typeof profileInputSchema>;
export type SearchInput = z.infer<typeof searchInputSchema>;
export type MenuInput = z.infer<typeof menuInputSchema>;
export type AddToCartInput = z.infer<typeof addToCartInputSchema>;
export type PreviewInput = z.infer<typeof previewInputSchema>;
export type PlaceOrderInput = z.infer<typeof placeOrderInputSchema>;
export type OrderIdInput = z.infer<typeof orderIdInputSchema>;
export type RestaurantOutput = z.infer<typeof restaurantOutputSchema>;
export type DishOutput = z.infer<typeof dishOutputSchema>;
export type CartOutput = z.infer<typeof cartOutputSchema>;
export type PreviewOutput = z.infer<typeof previewOutputSchema>;
export type OrderOutput = z.infer<typeof orderOutputSchema>;
