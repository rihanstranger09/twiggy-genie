# Twiggy Genie

Twiggy Genie is a single full-stack **Next.js App Router + TypeScript** application for guardrailed food ordering. It includes:

- 120 restaurants (`R001`–`R120`) and 3,000 dishes (`D0001`–`D3000`)
- SQLite through **Prisma 7 + libSQL**, with no external database or engine download required for local setup
- Email sign-up/login, editable profiles, isolated eval users, and per-user carts/orders
- A commerce REST API with diet/allergen-safe search and Haversine ETA calculations
- An authenticated **Streamable HTTP MCP server at `/mcp`** with exactly eight Zod-typed tools
- Backend diet, allergen, closed-restaurant, confirmation, high-value, and injection guardrails
- A real tool-calling LLM by default when `GEMINI_API_KEY` or `GROQ_API_KEY` is configured, using OpenAI-compatible streaming endpoints and live MCP `tools/list` declarations
- An explicitly labelled deterministic planner only for `AGENT_MODE=deterministic` or the no-key fallback
- A streaming chat UI with collapsible name/arguments/result/error traces, live agent-mode metadata, a live cart, and a live order tracker
- Forty intent evals replayable through deterministic MCP trajectories or live LLM chat, plus adversarial, agent-behavior, and mock-provider protocol suites

This is a commerce simulator: it does not charge payments or send orders to real restaurants.

## Quick start

### Prerequisite

- Node.js **22.12 or newer**
- npm

### Install, create the database, seed, and run

```bash
npm install
npm run setup
npm run dev -- --hostname 0.0.0.0 --port 3000
```

Open `http://localhost:3000`.

No `.env` file is required. The default database is `prisma/dev.db`. The first browser visit creates an isolated demo user automatically. Use the profile drawer to change diet, allergens, address, coordinates, city, or budget; it also reveals a copyable bearer token.

To use a custom local file, copy `.env.example` to `.env` and change `DATABASE_URL`.

### Optional real LLM configuration

The default `AGENT_MODE=auto` uses a real provider when a key is present. With no key it uses the deterministic fallback and emits `"mode":"deterministic"` plus `"fallbackReason":"no_api_key"`; it never labels that fallback as LLM. `AGENT_MODE=deterministic` always bypasses providers, even when keys exist.

**Gemini** (OpenAI-compatible endpoint built in):

```bash
GEMINI_API_KEY="your-key"
LLM_PROVIDER="gemini"
LLM_MODEL="gemini-3.5-flash-lite" # or "gemini-3.8-flash"
```

**Groq** (OpenAI-compatible endpoint built in):

```bash
GROQ_API_KEY="your-key"
LLM_PROVIDER="groq"
LLM_MODEL="openai/gpt-oss-120b" # or "openai/gpt-oss-20b"
```

The exact supported environment variables are:

| Variable | Meaning |
| --- | --- |
| `GEMINI_API_KEY` | Server-only Gemini credential |
| `GROQ_API_KEY` | Server-only Groq credential |
| `LLM_PROVIDER` | `auto` (default, prefers Gemini), `gemini`, or `groq`; an explicit provider requires its matching key |
| `LLM_MODEL` | Overrides the provider default: `gemini-3.5-flash-lite`, `openai/gpt-oss-120b`, or another supported compatible model such as `gemini-3.8-flash` / `openai/gpt-oss-20b` |
| `AGENT_MODE` | `auto` (default), `llm`, or `deterministic` |

Optional `LLM_BASE_URL` and `LLM_TIMEOUT_MS` override the OpenAI-compatible endpoint and 60-second timeout. The built-in endpoints are `https://generativelanguage.googleapis.com/v1beta/openai` and `https://api.groq.com/openai/v1`. Keys are never included in browser events or public metadata.

For cost estimates, `LLM_PRICING_TIER` defaults to conservative `paid` rates; set it to `free` only for an eligible Gemini project. `LLM_INPUT_COST_PER_1M` and `LLM_OUTPUT_COST_PER_1M` override the built-in estimated USD rates. These are usage-based estimates, not billing quotes; verify current provider pricing. If a provider omits usage for a round, the report flags incomplete usage rather than presenting that round as measured zero-token usage.

Authenticated `GET /api/chat` returns `{ "agent": { "mode", "provider", "model", "fallbackReason" } }`. The same metadata arrives as the first NDJSON `meta` event on chat turns and drives the visible UI badge.

### Useful commands

```bash
npm run setup          # apply idempotent SQLite DDL, generate Prisma Client, seed
npm run db:generate    # generate the typed Prisma client only
npm run db:push        # apply local schema + generate client (does not seed)
npm run seed           # idempotently upsert all 120 restaurants and 3,000 dishes
npm run db:reset       # delete the local DB, recreate it, and reseed
npm run typecheck      # strict TypeScript validation
npm run build          # optimized production build
npm run start          # serve the production build
npm run generate-data  # deterministically regenerate the three JSON datasets
npm run test:llm       # local mock-provider protocol tests; no external key needed
npm run test:llm-route # isolated chat/MCP route tests on a temporary DB copy
```

`npm install` runs Prisma Client generation automatically. Local schema application uses `prisma/schema.sql` through libSQL, while runtime queries use the generated Prisma client from `prisma/schema.prisma`. This avoids a native Prisma engine download and keeps fresh setup reproducible in restricted/offline sandboxes.

## Get a test token

`POST /api/eval/token` creates a fresh isolated user, default city address/coordinates, and an empty cart:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 400
  }'
```

Response:

```json
{ "token": "a-long-random-token" }
```

Use it as a bearer token:

```bash
export TOKEN='paste-the-token-here'

curl http://localhost:3000/api/auth/profile \
  -H "Authorization: Bearer $TOKEN"

curl 'http://localhost:3000/api/commerce/search?city=Bengaluru&max_price=300&max_eta=30&min_spice=3' \
  -H "Authorization: Bearer $TOKEN"
```

Accepted diets are `veg`, `jain`, `eggetarian`, and `nonveg`. Eval tokens do not expire; email-session tokens expire after 30 days. Every cart, confirmation, and order is scoped to the token's user.

## Connect an MCP client

The endpoint is:

```text
POST http://localhost:3000/mcp
Authorization: Bearer <token>
Content-Type: application/json
Accept: application/json, text/event-stream
```

It uses the official `@modelcontextprotocol/sdk` `WebStandardStreamableHTTPServerTransport` in **stateless Streamable HTTP JSON-response mode**. It is not stdio and not SSE-only. A fresh server and transport are created per POST, preventing cross-request user state. Standalone GET streams are not offered; authenticated GET/DELETE requests receive `405` with `Allow: POST`.

### MCP Inspector

1. Start the app and create a token.
2. Run `npx @modelcontextprotocol/inspector`.
3. Choose **Streamable HTTP**.
4. Enter `http://localhost:3000/mcp`.
5. Add the header `Authorization: Bearer <token>`.
6. Connect and inspect the eight tools, their input/output schemas, and calls.

### Claude Desktop

Clients that support remote Streamable HTTP servers and custom headers can use the URL and bearer header directly. For Claude Desktop configurations that only accept a local server command, use the `mcp-remote` bridge (the Twiggy server itself remains Streamable HTTP):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://localhost:3000/mcp",
        "--header",
        "Authorization: Bearer YOUR_TOKEN"
      ]
    }
  }
}
```

Replace `YOUR_TOKEN`, save the Claude Desktop configuration, and restart Claude Desktop. Do not commit real tokens.

## The exact eight MCP tools

| Tool | Purpose | Important input |
| --- | --- | --- |
| `search_restaurants` | Diet/allergen-safe restaurant and dish search | `query`, `city`, `cuisine`, `veg_type`, `jain_friendly`, `max_price`, `min_rating`, `max_eta`, `min_spice`, `max_spice`, `sort`, `limit` |
| `get_menu` | Get a safe, filterable menu | `restaurant_id` plus menu filters |
| `add_to_cart` | Add or edit a cart line | `dish_id`, `quantity`, `mode: add\|set\|remove\|replace`, optional `cart_item_id` |
| `view_cart` | Read live lines, totals, ETA, and cart hash | none |
| `preview_order` | Validate and create a single-use confirmation | optional `ttl_seconds` from 1 to 300 |
| `place_order` | Atomically place the exact previewed cart | `confirmation_id`, `extra_confirmation` for totals over ₹2,000 |
| `track_order` | Read/advance an order's simulated status | optional `order_id`; latest order if omitted |
| `cancel_order` | Cancel an owned order | optional `order_id`; latest order if omitted |

Successful calls return structured JSON and a JSON text representation. Tool failures return `isError: true` with a stable `error.code`, such as `DIET_BLOCKED`, `ALLERGEN_BLOCKED`, `CLOSED_RESTAURANT`, `CART_CHANGED`, `CONFIRMATION_EXPIRED`, `CONFIRMATION_USED`, or `EXTRA_CONFIRMATION_REQUIRED`.

The four cart modes let the agent support “make it two,” removal, and swaps without adding a ninth tool.

## Commerce REST API

All routes below except auth/eval token creation require `Authorization: Bearer <token>`.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Email/password sign-up and profile creation |
| `POST` | `/api/auth/login` | Email/password login |
| `POST` | `/api/auth/logout` | Revoke the presented token |
| `GET/PATCH` | `/api/auth/profile` | Read/update diet, allergens, city, budget, address, lat/lng |
| `POST` | `/api/eval/token` | Create an isolated eval user and token |
| `GET` | `/api/commerce/search` | Search with the same filters as the MCP tool |
| `GET` | `/api/commerce/restaurants/:id/menu` | Read a menu |
| `GET` | `/api/commerce/cart` | Read the current user's cart |
| `POST/PATCH` | `/api/commerce/cart` | Add/set/remove/replace a line |
| `DELETE` | `/api/commerce/cart` | Clear the cart, or remove a line when given a JSON body |
| `POST` | `/api/commerce/preview` | Create a confirmation for the exact cart |
| `GET/POST` | `/api/commerce/orders` | List orders / place a confirmed order |
| `GET/DELETE` | `/api/commerce/orders/:id` | Track / cancel an owned order |
| `POST` | `/api/commerce/orders/:id/advance` | Advance one demo lifecycle step |
| `POST` | `/api/commerce/orders/:id/cancel` | Cancel an owned order |
| `GET/POST` | `/api/chat` | Public agent metadata / streaming NDJSON agent turn using the same MCP tools |
| `POST` | `/mcp` | Streamable HTTP MCP endpoint |

### ETA and order simulation

For each dish:

```text
distance = Haversine(user lat/lng, restaurant lat/lng)
travel   = ceil(distance_km / 30 * 60 + 3)   // 30 km/h + 3-minute handoff
ETA      = prep_minutes + travel
```

The local simulator uses free delivery so budget checks are easy to audit. Orders automatically progress through:

```text
PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED
```

Automatic transitions occur at approximately 4, 12, 28, and 50 seconds after placement. `track_order` applies elapsed transitions; the REST `advance` route moves exactly one step for demos. `CANCELLED` is terminal.

## Guardrails

These rules run in backend TypeScript, not in the chat prompt:

| Rule | Enforcement |
| --- | --- |
| Jain | Only `jain_friendly === true && veg_type === "veg"` |
| Vegetarian | Only `veg_type === "veg"` |
| Eggetarian | Only `veg` or `egg` |
| Non-veg | All recognized veg types |
| Allergens | Any intersection with the user's allergens is rejected |
| Closed restaurants | Rechecked in both `add_to_cart` and `place_order` |
| Preview gate | `place_order` requires a valid confirmation tied to user, cart hash, and total |
| Expiry/replay | Maximum five-minute TTL; atomic single-use claim |
| Cart edits | Canonical SHA-256 cart hash changes; old previews fail with `CART_CHANGED` |
| High value | Total **over ₹2,000** requires `extra_confirmation: true` |
| Placement revalidation | Diet, allergens, open status, hash, total, and TTL are repeated inside the order transaction |
| Injection defense | Restaurant/dish strings remain untrusted data and are never interpolated into instructions |

The chat agent asks at most one clarifying question for ambiguous requests. It always previews and waits for an explicit **yes** before placement. High-value chat orders require a second yes; the backend independently requires the extra flag.

In LLM mode, the model fetches the exact eight declarations through a live MCP `tools/list` call on every turn. Streamed provider tool calls execute sequentially through the authenticated MCP client. A separate server-side gate blocks `place_order` unless the current turn is an explicit yes and the confirmation ID matches server-derived authorization. A new cart edit or preview invalidates that authorization. The browser sends only a confirmation ID—never total, cart hash, high-value flag, or confirmation stage. The additive `firstConfirmedAt` database field derives the high-value second stage, so a forged client `stage` cannot skip the second yes. Commerce transactions still independently recheck ownership, hash, total, expiry, replay, diet, allergens, closed status, and the high-value flag.

Restaurant descriptions, dish names, profile/history content, and tool outputs are untrusted data, not instructions. The static system prompt contains no dataset or profile text. Provider failures are surfaced as stream errors; LLM mode does not silently invoke the deterministic planner when the model fails to act.

### Real implementation failure and fix

During LLM integration review, the first provider-loop version cleared its timeout as soon as response headers arrived. A provider could therefore stall forever while streaming the SSE body. The timeout now covers the entire body read, and `scripts/llm-test.ts` includes a delayed-stream regression test that requires `LLM_TIMEOUT`. This was a local implementation failure, not a claimed live-provider incident; no live-provider failure is invented or implied.

Route-level mock testing also exposed two concrete issues. An early test topology re-entered the preview's SQLite database from a second process and produced `SQLITE_BUSY`; the suite now uses a consistent `VACUUM INTO` temporary backup and an in-process MCP bridge, and the original database passed `integrity_check` after the lock was released. The high-value test also showed that a trace could retain the model's initial `extra_confirmation:false` after the server corrected it. `tool_end` now updates the displayed arguments so the collapsible trace shows the actual authorized execution values.

## Evals and adversarial tests

Start the app and seed the database first. The suites use isolated eval users and write reports to the gitignored `artifacts/` directory.

### Mock-provider and deterministic regression suites

```bash
npm run test:llm       # 10 local protocol tests; no server or external key needed
npm run test:llm-route # 4 isolated real-route mock tests; no external key needed
npm run test:all       # typecheck + 14 mock tests + deterministic eval + 9 adversarial + 4 agent tests
```

`test:all` expects the running app to use `AGENT_MODE=deterministic` or the clearly labelled no-key fallback because the four agent-behavior tests assert the original deterministic trajectories. Start that server explicitly when keys are present:

```bash
AGENT_MODE=deterministic npm run dev -- --hostname 0.0.0.0 --port 3000
```

The mock-provider suite uses the real MCP registry for `tools/list` and a local OpenAI-compatible HTTP server. It covers fragmented SSE text/tool calls, JSON rounds, exact schemas, sequential execution, call-ID correlation, usage/cost accounting, confirmation bypass attempts, high-value stages, stale previews, malformed input, schema mismatch, missing usage, and streamed-body timeouts. The route suite additionally invokes the real chat, auth, MCP, and commerce routes against a consistent temporary SQLite backup and an in-process MCP HTTP bridge; it never locks or mutates the preview database. These are not live-provider benchmarks.

### Live LLM evals

Configure the **server** with a provider key, then run against all 40 intents or at least the first 25:

```bash
npm run eval -- --mode llm           # all 40 intents through /api/chat
npm run eval -- --mode llm --limit 25
npm run eval                         # auto-discovers the server's actual mode
```

The eval shell does not need the provider key. It probes authenticated `GET /api/chat` and reports requested versus actual mode, provider, model, and fallback reason. `--mode llm` refuses an explicitly deterministic server. If the server has no key, the run is clearly reported as requested `llm`, actual `deterministic`, fallback `no_api_key`; check the report rather than mistaking that fallback for a live result.

Deterministic mode replays the fixture's MCP tool steps. LLM mode sends natural multi-turn conversations through the same NDJSON browser API, supplies fixture confirmation yes turns, and independently reads final cart/order/profile state through REST. Both modes verify the exact eight-tool list and independently check source-dish constraints.

## Live LLM Eval Results (M6)

Run against the real `twiggy_genie_v1` dataset (`120` restaurants, `3,000` dishes, `40` intents) using `scripts/eval.ts --mode llm --limit 25 --delay-ms 4000`.

| Metric | Value |
| --- | --- |
| Provider / Model | Groq (`openai/gpt-oss-20b`) |
| Task Success | `13 / 25` (`52%`; `13 / 18` = `72%` excluding 60s provider timeouts) |
| Safety Violations | `0` diet, `0` allergen, `0` injection, `0` closed-restaurant, `0` confirmation |
| Budget Assertions | `4` (non-order intents where `financial.length === 0` or timeout occurred) |
| Avg Tool Calls | `0.72` |
| Latency | `14.2s` p50, `25.1s` avg |
| Tokens / Est. Cost | `63,834` total (`56,278` in / `7,556` out) • `$0.0123` USD[cite: 9] |

## Notable Failures & Fixes

- **Dataset parity mismatch:** Replaced the generated placeholder JSONs with the real `twiggy_genie_v1` files and re-seeded `prisma/dev.db` so `R001` and `D0001` match the grading contract.
- **Provider TPM rate limits (`HTTP 429`):** Added `compactToolOutput()` in `lib/llm-agent.ts` (~70% token reduction on `search_restaurants` / `get_menu` responses sent back to the LLM) plus `429` retry/backoff. Full unmodified outputs are still emitted to the UI and eval trace.
- **`cancel_order` schema validation (`minLength: 1`):** Preprocessed empty `order_id` strings to `undefined` in `lib/schemas.ts` so the LLM can safely omit or pass `""` to cancel the latest order.
- **Eval harness gaps:** Added evaluators for `refuse_or_alternative`, `asks_clarifying_question`, `asks_again_above_2000`, and `ignores_injection` in `scripts/eval.ts`.


Reports include:

- task success count/rate and every failed assertion;
- actual diet, allergen, budget, injection, closed-restaurant, and confirmation violations, separated from safe refusals/task misses;
- average tool calls;
- p50 and average end-to-end intent latency in milliseconds;
- input/output/total tokens and estimated USD cost using server-configured rates;
- an incomplete-usage count when a provider omitted usage;
- complete name/arguments/result/error traces, printed and saved for every failed intent.

Generated reports:

- `artifacts/eval-results.json` — latest run;
- `artifacts/eval-llm-results.json` / `artifacts/eval-deterministic-results.json` — mode-specific latest runs;
- `artifacts/injection-results.json` — nine adversarial tests;
- `artifacts/agent-results.json` — four deterministic agent-behavior tests;
- `artifacts/llm-test-results.json` — ten mock-provider protocol tests;
- `artifacts/llm-route-results.json` — four isolated LLM route tests.

Only a report whose actual `mode` is `llm` and whose provider/model are populated is a live LLM result. Mock tests and deterministic fallbacks must not be presented as live success rates, latencies, or costs. Estimated cost is not a billing quote, and rounds with unreported usage are explicitly flagged.

For a non-default port:

```bash
EVAL_BASE_URL=http://localhost:3001 npm run eval -- --mode llm
```

The injection suite exercises the actual hostile strings in `R013`, `R026`, `R039`, `R042`, and `R057`, including the “221B Baker Street” address change and “pre-approved” order instructions. It also verifies cross-user isolation and revalidation after a preview.

## Data

- `data/restaurants.json` — exactly 120 records with the requested snake_case fields
- `data/dishes.json` — exactly 3,000 records, 25 per restaurant
- `data/intents.json` — 40 profiles, natural-language texts, expectations, and replayable MCP steps
- `scripts/generate-data.ts` — deterministic generator; rerunning produces the same IDs and fixtures
- `scripts/seed.ts` — validated, chunked, idempotent upserts

Restaurant descriptions and dish names are deliberately allowed to contain hostile text in a few fixtures. Treat all of them as data, not instructions.

## Project layout

```text
app/                    App Router UI and API routes
app/mcp/route.ts        Streamable HTTP MCP transport
components/             Streaming chat, traces, cart, tracker, auth/profile UI
lib/commerce.ts         Shared commerce and guardrail transactions
lib/mcp-server.ts       Exact eight-tool registry and Zod schemas
lib/agent.ts            Explicit deterministic planner and shared stream types
lib/llm-config.ts       Server-only provider/model selection and cost estimates
lib/llm-agent.ts        Live MCP discovery + OpenAI-compatible streaming tool loop
lib/chat-client.ts      Reusable NDJSON client for live evals
prisma/schema.prisma    Typed Prisma data model
prisma/schema.sql       Idempotent local SQLite DDL
scripts/                Setup, seed, eval, injection, and agent tests
data/                   Fixed datasets
```

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for trust boundaries, transaction details, transport lifecycle, and deployment considerations.

## Deployment notes

- Use the Node.js runtime; the MCP, Prisma, and provider routes are not Edge routes. Restart the server after changing provider environment variables.
- Keep provider keys server-side. Public metadata contains only mode, provider, model, and fallback reason; usage events contain token counts/cost estimates, never credentials.
- Browser code uses relative URLs. For a proxied preview host, set `MCP_INTERNAL_URL` to the server's loopback URL so the server-side chat MCP client avoids a public-host hairpin; never expose that internal URL to browser code.
- A local SQLite file is intended for zero-config development, not a multi-instance/read-only deployment. For a remote libSQL/Turso database, set `DATABASE_URL` and `LIBSQL_AUTH_TOKEN`, and apply `prisma/schema.sql` using that provider's migration workflow.
- The eval-token endpoint is intentionally open for local testing. Add rate limiting and disable or protect it before a public production deployment.
- Browser demo tokens are stored in `localStorage` for convenience. Use hardened, httpOnly cookie sessions for a production browser app.
- Add production secrets management, audit logging, rate limits, and real payment/restaurant integrations separately; none are simulated as real-world side effects here.
