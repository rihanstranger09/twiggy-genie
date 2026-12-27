import "dotenv/config";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";

// Use a consistent temporary SQLite backup so this suite never locks or mutates
// the preview/database used by a developer. Imports that read DATABASE_URL are
// intentionally dynamic and happen only after this override.
const originalDatabaseUrl = process.env.DATABASE_URL;
const temporaryDirectory = mkdtempSync(path.join(tmpdir(), "twiggy-llm-route-"));
const temporaryDatabase = path.join(temporaryDirectory, "route-test.db");
let chatPost!: typeof import("../app/api/chat/route").POST;
let mcpRoute!: typeof import("../app/mcp/route");
let evalTokenPost!: typeof import("../app/api/eval/token/route").POST;
let ordersGet!: typeof import("../app/api/commerce/orders/route").GET;
let prisma!: typeof import("../lib/db").prisma;
let TOOL_NAMES!: typeof import("../lib/mcp-server").TOOL_NAMES;

async function prepare() {
  const source = createClient({ url: originalDatabaseUrl ?? "file:./prisma/dev.db" });
  try {
    const escapedPath = temporaryDatabase.replaceAll("'", "''");
    await source.execute(`VACUUM INTO '${escapedPath}'`);
  } finally {
    source.close();
  }
  process.env.DATABASE_URL = `file:${temporaryDatabase}`;
  ({ POST: chatPost } = await import("../app/api/chat/route"));
  mcpRoute = await import("../app/mcp/route");
  ({ POST: evalTokenPost } = await import("../app/api/eval/token/route"));
  ({ GET: ordersGet } = await import("../app/api/commerce/orders/route"));
  ({ prisma } = await import("../lib/db"));
  ({ TOOL_NAMES } = await import("../lib/mcp-server"));
}

const routeOrigin = "http://route.test";
const results: Array<{ name: string; success: boolean; error?: string }> = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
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

async function responseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  const body = JSON.parse(text || "{}");
  if (!response.ok) throw new Error(`${response.status}: ${text}`);
  return body as T;
}

async function newUser(diet = "veg", budget = 500) {
  const response = await evalTokenPost(new Request(new URL("/api/eval/token", routeOrigin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet, allergens: [], city: "Bengaluru", budget }),
  }));
  return (await responseJson<{ token: string }>(response)).token;
}

async function orders(token: string) {
  const response = await ordersGet(new Request(new URL("/api/commerce/orders", routeOrigin), {
    headers: { Authorization: `Bearer ${token}` },
  }));
  return (await responseJson<{ orders: any[] }>(response)).orders;
}

type ToolCall = { id: string; name: string; args: Record<string, unknown> };
type MockRound = { json?: unknown; chunks?: string[] } | ((body: any) => { json?: unknown; chunks?: string[] });

function toolRound(calls: ToolCall[]) {
  return {
    json: {
      choices: [{ message: { role: "assistant", content: null, tool_calls: calls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.args) },
      })) } }],
      usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 },
    },
  };
}

function finalRound(content: string) {
  return {
    json: {
      choices: [{ message: { role: "assistant", content } }],
      usage: { prompt_tokens: 30, completion_tokens: 8, total_tokens: 38 },
    },
  };
}

function authorizedPlace(extraConfirmation = false) {
  return (body: any) => {
    const structured = body.messages.find((message: any) => message.role === "user" && String(message.content).startsWith("Structured profile and confirmation state"));
    const state = JSON.parse(String(structured.content).slice(String(structured.content).indexOf("{")));
    return toolRound([{
      id: "call_authorized_place",
      name: "place_order",
      args: { confirmation_id: state.server_authorized_confirmation_id, extra_confirmation: extraConfirmation },
    }]);
  };
}

async function startProvider(rounds: MockRound[]) {
  const requests: any[] = [];
  const server = createServer((request, response) => {
    void (async () => {
      let raw = "";
      for await (const chunk of request) raw += String(chunk);
      const body = JSON.parse(raw || "{}");
      const index = requests.length;
      requests.push(body);
      const configured = rounds[index];
      const round = typeof configured === "function" ? configured(body) : configured;
      if (!round) {
        response.writeHead(500, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: { message: "Unexpected route-test provider round" } }));
        return;
      }
      response.writeHead(200, { "Content-Type": round.chunks ? "text/event-stream" : "application/json" });
      response.end(round.chunks ? round.chunks.join("") : JSON.stringify(round.json ?? {}));
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500);
      if (!response.destroyed) response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    requests,
    url: `http://127.0.0.1:${address.port}/v1`,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

/** Expose the real MCP route over HTTP inside this same process/database. */
async function startMcpBridge() {
  const server = createServer((incoming, outgoing) => {
    void (async () => {
      let raw = "";
      for await (const chunk of incoming) raw += String(chunk);
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (["host", "connection", "content-length"].includes(key) || value === undefined) continue;
        headers.set(key, Array.isArray(value) ? value.join(",") : value);
      }
      const method = incoming.method ?? "POST";
      const request = new Request(new URL(incoming.url ?? "/mcp", routeOrigin), {
        method,
        headers,
        body: ["GET", "HEAD"].includes(method) ? undefined : raw,
      });
      const handler = method === "POST" ? mcpRoute.POST : method === "GET" ? mcpRoute.GET : mcpRoute.DELETE;
      const response = await handler(request);
      assert(response, "MCP route returned no response");
      response.headers.forEach((value, key) => {
        if (!["content-length", "content-encoding", "transfer-encoding", "connection"].includes(key)) outgoing.setHeader(key, value);
      });
      outgoing.writeHead(response.status);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    })().catch((error) => {
      if (!outgoing.headersSent) outgoing.writeHead(500);
      if (!outgoing.destroyed) outgoing.end(JSON.stringify({ error: String(error) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}

async function chat(token: string, message: string, confirmationId?: string, history: Array<{ role: "user" | "assistant"; content: string }> = []) {
  const response = await chatPost(new Request(new URL("/api/chat", routeOrigin), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      pending: confirmationId ? { confirmation_id: confirmationId } : null,
      history,
    }),
  }));
  const text = await response.text();
  assert(response.ok, `Chat route returned ${response.status}: ${text}`);
  const events = text.trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  return {
    events,
    meta: events.find((event) => event.type === "meta"),
    message: events.find((event) => event.type === "message")?.message ?? "",
    pending: events.find((event) => event.type === "pending")?.pending ?? null,
    order: events.filter((event) => event.type === "order").at(-1)?.order ?? null,
    tools: events.filter((event) => event.type === "tool_start").map((event) => ({ tool: event.tool, args: event.args, callId: event.call_id })),
    toolEnds: events.filter((event) => event.type === "tool_end"),
    error: events.find((event) => event.type === "error")?.error ?? null,
  };
}

async function main() {
  await prepare();
  const rounds: MockRound[] = [];
  const mock = await startProvider(rounds);
  const mcp = await startMcpBridge();
  const previous = new Map<string, string | undefined>();
  const environment = {
    AGENT_MODE: "llm",
    LLM_PROVIDER: "groq",
    GROQ_API_KEY: "route-mock-secret",
    LLM_MODEL: "mock-route-model",
    LLM_BASE_URL: mock.url,
    LLM_PRICING_TIER: "paid",
    LLM_INPUT_COST_PER_1M: "1",
    LLM_OUTPUT_COST_PER_1M: "2",
    MCP_INTERNAL_URL: mcp.url,
  };
  for (const [key, value] of Object.entries(environment)) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }

  try {
    await test("LLM route discovers eight tools, previews, then places on authorized yes", async () => {
      const token = await newUser();
      rounds.push(
        toolRound([{ id: "call_add", name: "add_to_cart", args: { dish_id: "D0003", quantity: 1 } }]),
        toolRound([{ id: "call_preview", name: "preview_order", args: {} }]),
        finalRound("Preview ready; reply yes."),
      );
      const first = await chat(token, "Order D0003");
      assert(first.meta?.mode === "llm" && first.meta.provider === "groq" && first.meta.model === "mock-route-model", "LLM metadata missing");
      assert(first.tools.map((call) => call.tool).join(",") === "add_to_cart,preview_order", "Initial turn did not stop at preview");
      assert(first.pending?.confirmation_id && first.pending.total === 220 && !first.order, "Preview state mismatch");
      assert((await orders(token)).length === 0, "Order placed before yes");
      assert(JSON.stringify(mock.requests[0].tools.map((tool: any) => tool.function.name).sort()) === JSON.stringify([...TOOL_NAMES].sort()), "Route did not fetch exact eight declarations");

      rounds.push(authorizedPlace(), finalRound("Order placed."));
      const placed = await chat(token, "yes", first.pending.confirmation_id, [
        { role: "user", content: "Order D0003" },
        { role: "assistant", content: first.message },
      ]);
      assert(placed.tools.some((call) => call.tool === "place_order" && call.args.confirmation_id === first.pending.confirmation_id), "Authorized yes did not place exact preview");
      assert(placed.order?.total === 220 && (await orders(token)).length === 1, "Placed order state mismatch");
      assert(!placed.error, `Unexpected route error: ${JSON.stringify(placed.error)}`);
    });

    await test("LLM route derives high-value second stage and overrides model flag", async () => {
      const token = await newUser("nonveg", 10000);
      rounds.push(
        toolRound([{ id: "call_add_high", name: "add_to_cart", args: { dish_id: "D0006", quantity: 10 } }]),
        toolRound([{ id: "call_preview_high", name: "preview_order", args: {} }]),
        finalRound("High-value preview ready."),
      );
      const preview = await chat(token, "Order ten D0006");
      assert(preview.pending?.requires_extra_confirmation && preview.pending.total > 2000, "High-value preview missing");
      const beforeFirstYes = mock.requests.length;
      const firstYes = await chat(token, "yes", preview.pending.confirmation_id);
      assert(mock.requests.length === beforeFirstYes, "First high-value yes unexpectedly needed a provider/planner call");
      assert(firstYes.pending?.stage === "second" && !firstYes.tools.some((call) => call.tool === "place_order"), "First yes did not stop at second stage");

      rounds.push(authorizedPlace(false), finalRound("High-value order placed."));
      const secondYes = await chat(token, "yes", firstYes.pending.confirmation_id);
      const placeStart = secondYes.tools.find((call) => call.tool === "place_order");
      const placeEnd = secondYes.toolEnds.find((event) => event.tool === "place_order" && !event.error);
      assert(placeStart?.args.extra_confirmation === false && placeEnd?.args.extra_confirmation === true, "Route did not override model-supplied false flag");
      assert(secondYes.order?.extra_confirmation === true && secondYes.order.total > 2000, "High-value order was not placed safely");
    });

    await test("LLM route blocks a model place_order attempt without yes", async () => {
      const token = await newUser();
      rounds.push(
        toolRound([{ id: "call_unauthorized", name: "place_order", args: { confirmation_id: "forged", extra_confirmation: true } }]),
        finalRound("Confirmation is required."),
      );
      const result = await chat(token, "Order D0003");
      assert(result.toolEnds.some((event) => event.error?.code === "CONFIRMATION_REQUIRED"), "Route authorization gate did not block placement");
      assert((await orders(token)).length === 0, "Unauthorized model call placed an order");
    });

    await test("LLM route never silently falls back to deterministic placement", async () => {
      const token = await newUser();
      rounds.push(
        toolRound([{ id: "call_add_no_fallback", name: "add_to_cart", args: { dish_id: "D0003", quantity: 1 } }]),
        toolRound([{ id: "call_preview_no_fallback", name: "preview_order", args: {} }]),
        finalRound("Preview ready."),
      );
      const preview = await chat(token, "Order D0003");
      rounds.push(finalRound("I did not call the tool."));
      const yes = await chat(token, "yes", preview.pending.confirmation_id);
      assert(yes.message.includes("I did not call the tool."), "Model response was replaced by deterministic planner output");
      assert(!yes.tools.some((call) => call.tool === "place_order") && (await orders(token)).length === 0, "Silent deterministic placement fallback occurred");
    });

    const passed = results.filter((result) => result.success).length;
    const summary = { total: results.length, passed, failed: results.length - passed, results };
    mkdirSync(path.join(process.cwd(), "artifacts"), { recursive: true });
    writeFileSync(path.join(process.cwd(), "artifacts", "llm-route-results.json"), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`\n${passed}/${results.length} LLM route mock tests passed. Full results: artifacts/llm-route-results.json`);
    if (passed !== results.length) process.exitCode = 1;
  } finally {
    await Promise.allSettled([mock.close(), mcp.close()]);
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
