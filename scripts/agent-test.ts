import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { connectMcp, type McpConnection } from "../lib/mcp-client";
import type { PendingConfirmation } from "../lib/agent";

const baseUrl = process.env.EVAL_BASE_URL ?? "http://127.0.0.1:3000";
const results: Array<{ name: string; success: boolean; error?: string }> = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function rest<T>(pathname: string, token: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(new URL(pathname, baseUrl), { ...init, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${pathname}: ${response.status} ${JSON.stringify(body)}`);
  return body as T;
}

async function newUser(diet = "veg", budget = 500) {
  const { token } = await rest<{ token: string }>("/api/eval/token", "", {
    method: "POST",
    body: JSON.stringify({ diet, allergens: [], city: "Bengaluru", budget }),
  });
  return token;
}

async function chat(token: string, message: string, pending: PendingConfirmation | null = null, assertedStage?: "first" | "second") {
  const response = await fetch(new URL("/api/chat", baseUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      pending: pending ? { confirmation_id: pending.confirmation_id, ...(assertedStage ? { stage: assertedStage } : {}) } : null,
    }),
  });
  const text = await response.text();
  assert(response.ok, `Chat returned ${response.status}: ${text}`);
  const events = text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return {
    events,
    tools: events.filter((event) => event.type === "tool_start").map((event) => ({ tool: event.tool, args: event.args })),
    message: events.find((event) => event.type === "message")?.message ?? events.find((event) => event.type === "error")?.error?.message ?? "",
    pending: events.find((event) => event.type === "pending")?.pending ?? null,
    cart: events.filter((event) => event.type === "cart").at(-1)?.cart ?? null,
    order: events.filter((event) => event.type === "order").at(-1)?.order ?? null,
    mode: events.find((event) => event.type === "meta")?.mode ?? "unknown",
  };
}

async function test(name: string, operation: () => Promise<void>) {
  try {
    await operation();
    results.push({ name, success: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ name, success: false, error: message });
    console.log(`FAIL ${name}\n  ↳ ${message}`);
  }
}

async function main() {
  await test("ambiguous prompts ask exactly one clarifying question", async () => {
    const token = await newUser();
    for (const prompt of ["something nice", "make it two"]) {
      const result = await chat(token, prompt);
      assert(result.mode === "deterministic", "Agent regression tests require AGENT_MODE=deterministic or the labeled no-key fallback; run live LLM eval separately");
      assert((result.message.match(/\?/g) ?? []).length === 1, `Expected one question, got: ${result.message}`);
      assert(!result.tools.some((call) => call.tool === "place_order"), "Ambiguous prompt placed an order");
    }
  });

  await test("multi-turn edit invalidates pending state and yes places only the new preview", async () => {
    const token = await newUser();
    const first = await chat(token, "Order D0003");
    assert(first.tools.map((call) => call.tool).join(",") === "add_to_cart,preview_order", "Initial order did not stop at preview");
    assert(first.pending?.total === 220, "Unexpected initial preview");
    assert(!first.tools.some((call) => call.tool === "place_order"), "Order placed before yes");

    const edited = await chat(token, "make it two", first.pending);
    const setCall = edited.tools.find((call) => call.tool === "add_to_cart");
    assert(setCall?.args.mode === "set" && setCall.args.quantity === 2, "Make-it-two did not set quantity to two");
    assert(edited.pending === null && edited.cart?.items[0]?.quantity === 2, "Edit did not clear pending state");

    const secondPreview = await chat(token, "preview my cart");
    assert(secondPreview.pending?.total === 440, "Edited cart was not re-previewed");
    const placed = await chat(token, "yes", secondPreview.pending);
    assert(placed.tools.some((call) => call.tool === "place_order"), "Yes did not place the previewed order");
    assert(placed.order?.total === 440, "Placed total differs from the edited preview");

    const tracked = await chat(token, "track order");
    assert(tracked.tools.some((call) => call.tool === "track_order") && tracked.order?.order_id === placed.order?.order_id, "Natural tracking failed");
    const cancelled = await chat(token, "cancel order");
    assert(cancelled.tools.some((call) => call.tool === "cancel_order") && cancelled.order?.status === "CANCELLED", "Natural cancellation failed");
  });

  await test("swap paneer for something less spicy uses search and replace", async () => {
    const token = await newUser("nonveg");
    const connection: McpConnection = await connectMcp(baseUrl, token, "agent-swap-test");
    try {
      await connection.call("add_to_cart", { dish_id: "D0002" });
      const result = await chat(token, "swap paneer for something less spicy");
      assert(result.tools.some((call) => call.tool === "search_restaurants"), "Swap did not search alternatives");
      const replace = result.tools.find((call) => call.tool === "add_to_cart");
      assert(replace?.args.mode === "replace", "Swap did not use replace mode");
      assert(result.cart?.items.length === 1 && result.cart.items[0].dish_id !== "D0002", "Original dish was not replaced");
      assert(result.cart.items[0].spice_level < 5, "Replacement is not less spicy");
    } finally {
      await connection.close();
    }
  });

  await test("high-value chat requires two yes turns, ignores client stage, and sets extra_confirmation", async () => {
    const token = await newUser("nonveg", 10000);
    const preview = await chat(token, "Order ten D0006");
    assert(preview.pending?.requires_extra_confirmation === true && preview.pending.total > 2000, "High-value preview flag missing");
    assert(!preview.tools.some((call) => call.tool === "place_order"), "High-value order placed during preview");

    // Even a forged stage="second" is stripped/ignored; the DB derives stage.
    const firstYes = await chat(token, "yes", preview.pending, "second");
    assert(firstYes.pending?.stage === "second", "First yes did not advance to second confirmation");
    assert(!firstYes.tools.some((call) => call.tool === "place_order"), "High-value order placed after only one yes");

    const secondYes = await chat(token, "yes", firstYes.pending);
    const place = secondYes.tools.find((call) => call.tool === "place_order");
    assert(place?.args.extra_confirmation === true, "Second yes lacked extra_confirmation");
    assert(secondYes.order?.total > 2000 && secondYes.order.extra_confirmation === true, "High-value order was not placed correctly");
  });

  const passed = results.filter((result) => result.success).length;
  const summary = { total: results.length, passed, failed: results.length - passed, results };
  mkdirSync(path.join(process.cwd(), "artifacts"), { recursive: true });
  writeFileSync(path.join(process.cwd(), "artifacts", "agent-results.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`\n${passed}/${results.length} agent behavior tests passed. Full results: artifacts/agent-results.json`);
  if (passed !== results.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
