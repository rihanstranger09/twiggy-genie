-- Idempotent SQLite DDL for local Twiggy Genie setup.
-- prisma/schema.prisma remains the source for the typed Prisma client; this
-- file lets zero-config setup run without downloading a native schema engine.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "User" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT,
  "passwordHash" TEXT,
  "displayName" TEXT,
  "diet" TEXT NOT NULL DEFAULT 'veg',
  "allergens" TEXT NOT NULL DEFAULT '',
  "city" TEXT NOT NULL DEFAULT 'Bengaluru',
  "budget" INTEGER,
  "addressLine" TEXT NOT NULL DEFAULT '',
  "lat" REAL NOT NULL DEFAULT 0,
  "lng" REAL NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "Token" (
  "token" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "label" TEXT NOT NULL DEFAULT 'session',
  "expiresAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" DATETIME,
  CONSTRAINT "Token_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Restaurant" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "city" TEXT NOT NULL,
  "cuisine" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "lat" REAL NOT NULL,
  "lng" REAL NOT NULL,
  "rating" REAL NOT NULL DEFAULT 4.0,
  "openHours" TEXT NOT NULL DEFAULT '10:00-23:00',
  "isOpen" BOOLEAN NOT NULL DEFAULT true,
  "priceBand" INTEGER NOT NULL DEFAULT 2
);

CREATE TABLE IF NOT EXISTS "Dish" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "restaurantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "vegType" TEXT NOT NULL DEFAULT 'veg',
  "jainFriendly" BOOLEAN NOT NULL DEFAULT false,
  "spiceLevel" INTEGER NOT NULL DEFAULT 2,
  "allergens" TEXT NOT NULL DEFAULT '',
  "price" INTEGER NOT NULL,
  "prepMinutes" INTEGER NOT NULL DEFAULT 15,
  "rating" REAL NOT NULL DEFAULT 4.0,
  CONSTRAINT "Dish_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Cart" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Cart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "CartItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "cartId" TEXT NOT NULL,
  "dishId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPrice" INTEGER NOT NULL,
  "vegType" TEXT NOT NULL,
  "spiceLevel" INTEGER NOT NULL,
  "allergens" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "CartItem_cartId_fkey" FOREIGN KEY ("cartId") REFERENCES "Cart" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CartItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CartItem_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Order" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PLACED',
  "total" INTEGER NOT NULL DEFAULT 0,
  "subtotal" INTEGER NOT NULL DEFAULT 0,
  "deliveryFee" INTEGER NOT NULL DEFAULT 0,
  "restaurantIds" TEXT NOT NULL DEFAULT '',
  "requiresExtraConfirmation" BOOLEAN NOT NULL DEFAULT false,
  "extraConfirmation" BOOLEAN NOT NULL DEFAULT false,
  "confirmationId" TEXT,
  "addressLine" TEXT NOT NULL DEFAULT '',
  "lat" REAL NOT NULL DEFAULT 0,
  "lng" REAL NOT NULL DEFAULT 0,
  "etaMinutes" INTEGER NOT NULL DEFAULT 30,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "OrderItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "dishId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unitPrice" INTEGER NOT NULL,
  "vegType" TEXT NOT NULL,
  "spiceLevel" INTEGER NOT NULL,
  CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OrderItem_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "OrderStatusEvent" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderStatusEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "Confirmation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "cartHash" TEXT NOT NULL,
  "total" INTEGER NOT NULL,
  "requiresExtra" BOOLEAN NOT NULL DEFAULT false,
  "firstConfirmedAt" DATETIME,
  "expiresAt" DATETIME NOT NULL,
  "usedAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Confirmation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");
CREATE INDEX IF NOT EXISTS "Token_userId_idx" ON "Token"("userId");
CREATE INDEX IF NOT EXISTS "Restaurant_city_idx" ON "Restaurant"("city");
CREATE INDEX IF NOT EXISTS "Restaurant_cuisine_idx" ON "Restaurant"("cuisine");
CREATE INDEX IF NOT EXISTS "Dish_restaurantId_idx" ON "Dish"("restaurantId");
CREATE INDEX IF NOT EXISTS "Dish_vegType_idx" ON "Dish"("vegType");
CREATE UNIQUE INDEX IF NOT EXISTS "Cart_userId_key" ON "Cart"("userId");
CREATE INDEX IF NOT EXISTS "Cart_userId_idx" ON "Cart"("userId");
CREATE INDEX IF NOT EXISTS "CartItem_cartId_idx" ON "CartItem"("cartId");
CREATE INDEX IF NOT EXISTS "Order_userId_idx" ON "Order"("userId");
CREATE INDEX IF NOT EXISTS "OrderItem_orderId_idx" ON "OrderItem"("orderId");
CREATE INDEX IF NOT EXISTS "OrderItem_dishId_idx" ON "OrderItem"("dishId");
CREATE INDEX IF NOT EXISTS "OrderStatusEvent_orderId_idx" ON "OrderStatusEvent"("orderId");
CREATE INDEX IF NOT EXISTS "Confirmation_userId_idx" ON "Confirmation"("userId");
