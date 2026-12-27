# Twiggy Genie Architecture

## 1. System goals

Twiggy Genie is designed around one principle: **convenience can come from the agent, but permission must come from backend code**. The chat planner can choose tools, but it cannot waive a diet, allergen, restaurant-status, ownership, confirmation, or high-value rule.

The same commerce service backs three entry points:

1. commerce REST routes;
2. the authenticated Streamable HTTP MCP server;
3. the streaming web chat, which is an MCP client of that server.

This prevents the UI from becoming a weaker alternate path around the MCP guardrails.

## 2. Runtime and request topology

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Browser                                                                  │
│  Chat composer ── NDJSON ──> /api/chat                                   │
│  Cart/tracker ── REST ─────> /api/commerce/*                             │
│  Auth/profile ── REST ────> /api/auth/*                                  │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ Bearer token
                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Next.js App Router (Node.js runtime)                                     │
│                                                                          │
│  /api/chat                                                               │
│    ├─ requireUser(request)                                               │
│    ├─ load pending confirmation from DB (not browser totals/stage)       │
│    ├─ mode dispatch + server-derived confirmation authorization          │
│    ├─ LLM streaming tool loop OR explicit deterministic planner          │
│    └─ official MCP Client ───────────────┐                               │
│                                          │                               │
│  /api/commerce/* ───────────────┐        │                               │
│    └─ shared commerce services  │        ▼                               │
│                                 │  POST /mcp + Bearer                    │
│                                 │  WebStandardStreamableHTTPServerTransport│
│                                 │  fresh McpServer per request           │
│                                 │  exact 8 Zod-typed tools               │
│                                 └──────────────┬─────────────────────────┘
│                                                ▼                         │
│                                      lib/commerce.ts                     │
│                                                │                         │
│                                                ▼                         │
│                                      Prisma 7 Client                     │
│                                                │                         │
│                                                ▼                         │
│                                      libSQL adapter                      │
│                                                │                         │
│                                                ▼                         │
│                                      SQLite file / remote libSQL         │
└──────────────────────────────────────────────────────────────────────────┘

External eval/agent scripts ──> /api/eval/token ──> official MCP Client ──> /mcp
```

In LLM mode, the chat route's tool loop also makes server-side OpenAI-compatible `/chat/completions` requests to Gemini or Groq. It obtains function declarations from the same authenticated MCP `tools/list`, streams text/tool deltas, executes calls sequentially through MCP, and returns tool results to the provider. Provider credentials never enter browser code or public metadata.

### Trust boundaries

- The browser is untrusted. It may possess a bearer token, but cannot choose another user's ID or assert a high-value total, cart hash, confirmation stage, or placement authorization. Chat requests carry only a confirmation ID for pending state.
- MCP tool arguments are untrusted and Zod-validated.
- Restaurant descriptions, dish names, allergen strings, and tool outputs are untrusted data.
- The database is the authority for users, profiles, carts, confirmations, and orders.
- Only backend commerce functions can mark a confirmation used or create an order.

## 3. Authentication and tenancy

### Users and tokens

`User` stores email/password hash (for email accounts), diet, comma-separated allergens, city, budget, address, and coordinates. Eval users have a null email/password and a unique display name.

`Token` stores a cryptographically random 256-bit opaque token, user ID, label, optional expiry, and last-used time. Passwords are hashed with bcrypt. Auth tokens are looked up on every request; there is no global current-user variable.

Every commerce query includes the authenticated user ID:

- carts use `Cart.userId` as a unique key;
- cart items are reached through that cart;
- confirmations are fetched by both `id` and `userId`;
- orders are fetched by both `id` and `userId`;
- order creation uses the authenticated user's ID and address snapshot.

A missing order belonging to another user is reported as `ORDER_NOT_FOUND`, avoiding cross-tenant existence disclosure.

### Profile changes

Profile updates can change diet, allergens, city, budget, address, and coordinates. They invalidate outstanding confirmations. Placement still revalidates the current profile, which protects against out-of-band changes as well.

## 4. Data model and fixed dataset

### JSON contract

The files in `data/` retain the requested external snake_case fields and verbatim IDs:

- `R001` through `R120` — 120 restaurants;
- `D0001` through `D3000` — 3,000 dishes, exactly 25 per restaurant;
- 40 eval intents with profile, text, expectations, and deterministic tool steps.

The seed validates cardinality, unique IDs, restaurant references, veg types, and spice ranges before performing chunked upsert transactions. Re-running the seed does not duplicate records.

### Prisma mapping

SQLite does not provide the native enum/JSON conveniences used by some Postgres schemas. The Prisma model therefore stores:

- diet, veg type, and order status as constrained strings validated at the service boundary;
- allergens and restaurant ID lists as comma-separated strings;
- coordinates/ratings as floats and prices/prep times as integers;
- timestamps as `DateTime` values.

`lib/auth.ts` and `lib/commerce.ts` contain the list codecs. Zod schemas in `lib/schemas.ts` define the external API contract independently of storage.

### Local schema setup

Prisma 7's generated client uses a Rust-free query compiler and the libSQL driver adapter. `scripts/db-push.ts` applies the idempotent `prisma/schema.sql` DDL through libSQL, then `scripts/prisma-generate.mjs` generates the typed client using Prisma's bundled WASM schema build. This separation means local setup never needs to download a native schema engine.

The Prisma schema remains the source for client types and relations; the SQL file is the executable local SQLite schema. `db:reset` is the intentional path for destructive local schema changes.

## 5. Search and ETA

`searchRestaurants` loads restaurant/dish records and applies deterministic filters in TypeScript. This keeps case handling, diet logic, allergen logic, and ETA calculations identical across SQLite and remote libSQL.

Search always intersects requested filters with the user's safe diet/allergen set. Closed restaurants can be discovered and are explicitly labelled `is_open: false` / `restaurant_is_open: false`, but cannot be added or ordered.

For dish `d`, restaurant `r`, and user `u`:

```text
Δlat, Δlng converted to radians
a = sin²(Δlat/2) + cos(lat_u) cos(lat_r) sin²(Δlng/2)
distance_km = 2 * 6371 * asin(sqrt(a))
travel_minutes = ceil(distance_km / 30 * 60 + 3)
eta_minutes = d.prep_minutes + travel_minutes
```

`max_eta` is applied after this calculation, not to prep time alone. Restaurant ETA is the minimum ETA among its matching dishes. Cart ETA is the maximum line ETA, and that value is snapshotted on the order.

Sort options are recommended, price ascending/descending, rating descending, and ETA ascending. Result limits are bounded.

## 6. Cart model and edits

There is one active cart per user. A line snapshots display/commerce fields while retaining dish and restaurant relations for current-status revalidation.

The exact eight-tool contract handles edits through `add_to_cart.mode`:

| Mode | Behavior |
| --- | --- |
| `add` | Increase an existing line or create a new one |
| `set` | Set an existing line's quantity |
| `remove` | Delete an existing line |
| `replace` | Replace the dish on an existing line while retaining quantity |

Every new or changed dish passes closed-status, diet, and allergen checks. Quantity and distinct-line limits are bounded.

### Cart hash

The canonical hash input contains the user ID and each line's:

- cart item ID;
- dish ID;
- restaurant ID;
- quantity;
- unit price.

Lines are sorted by cart item ID, serialized as JSON, and hashed with SHA-256. Thus quantity changes, additions, removals, and replacements all alter the hash. The local simulator allows multi-restaurant carts and uses free delivery; subtotal, delivery fee, and total are returned separately.

## 7. Confirmation and order transaction

### State machine

```text
empty/active cart
      │ preview_order
      ▼
Confirmation { id, userId, cartHash, total, requiresExtra, expiresAt, usedAt=null }
      │ place_order(confirmation_id[, extra_confirmation=true])
      ▼
Order PLACED + OrderItems + PLACED status event
      │
      ├── cart lines deleted
      └── confirmation usedAt set atomically
```

For chat only, `Confirmation.firstConfirmedAt` is an additive nullable field that records the first explicit high-value yes. The chat route derives `stage="second"` from that server field; the browser cannot supply the stage. This spoken two-yes state machine is separate from, and does not weaken, the existing atomic `placeOrder` check for `requiresExtra` / `extra_confirmation`.

`preview_order`:

1. Rejects an empty cart.
2. Revalidates every line.
3. Computes the current hash and total.
4. Invalidates older unused previews for that user.
5. Creates a random UUID confirmation with a TTL of at most 300 seconds.
6. Sets `requires_extra_confirmation` when total is strictly greater than ₹2,000.

`place_order` performs fast specific error checks and then repeats all authoritative checks inside a Prisma interactive transaction:

1. Confirmation belongs to the user.
2. It is unused and unexpired.
3. The cart is nonempty.
4. Current hash and total match the confirmation.
5. High-value orders have the explicit extra flag.
6. Every current dish still passes closed/diet/allergen rules.
7. An atomic `updateMany` claims the confirmation only if it is still unused and unexpired.
8. The order, items, and initial status event are created and cart lines are deleted.

Any failure rolls back the transaction. The compare-and-set claim prevents two concurrent requests from spending the same confirmation.

Cart edits do not need to delete a confirmation: the hash/total comparison rejects its use. New previews and profile changes invalidate older confirmations explicitly.

## 8. Order lifecycle

`OrderStatusEvent` is an append-only history. The forward flow is:

```text
PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED
```

The elapsed-time thresholds are 0, 4, 12, 28, and 50 seconds. Tracking computes the appropriate target and appends any missed events. The manual REST advance endpoint moves one step. `DELIVERED` and `CANCELLED` are terminal; delivered orders cannot be cancelled.

This is a compressed simulator, not a real logistics provider.

## 9. MCP transport and tool registry

`app/mcp/route.ts` authenticates the bearer token before constructing:

- one `McpServer`;
- one `WebStandardStreamableHTTPServerTransport`;
- stateless mode (`sessionIdGenerator: undefined`);
- JSON-response mode (`enableJsonResponse: true`).

The transport receives `authInfo` containing the token, user ID, and scopes. The server closure also receives that same authenticated user, so no request can mutate global authentication state.

`lib/mcp-server.ts` registers exactly:

```text
search_restaurants  get_menu  add_to_cart  view_cart
preview_order       place_order  track_order  cancel_order
```

Each tool has Zod input and output schemas from `lib/schemas.ts`. Successful results include `structuredContent` and JSON text. Expected failures become `isError` results with stable machine-readable codes; SDK input/output validation failures are also returned as tool errors.

Standalone GET SSE streams are intentionally not offered. Streamable HTTP POST supports the required remote transport without tying the app to a long-lived process.

## 10. Streaming chat and LLM tool loop

`lib/llm-config.ts` resolves configuration on the server. `AGENT_MODE=auto` (the default) selects a real provider when `GEMINI_API_KEY` or `GROQ_API_KEY` is present; `LLM_PROVIDER` and `LLM_MODEL` override provider/model selection. `AGENT_MODE=deterministic` always uses `lib/agent.ts`. With no key, auto/llm uses that planner only as a fallback labelled `mode="deterministic"`, `fallbackReason="no_api_key"`. Public `GET /api/chat` metadata and every stream's first `meta` event expose mode, provider, model, and fallback reason, never credentials.

In LLM mode, `lib/llm-agent.ts`:

1. Makes a live authenticated MCP `tools/list` request and requires the exact eight tool names. The resulting input schemas become OpenAI function declarations; no duplicate local tool list is used.
2. Sends a concise static system policy, bounded user/assistant history, and structured profile/confirmation data. Dataset, profile, history, and tool strings are data, never system instructions.
3. Calls Gemini's or Groq's OpenAI-compatible `/chat/completions` endpoint with streaming and usage options. The parser supports SSE and JSON responses, fragmented text/tool arguments, CRLF boundaries, call IDs, provider errors, and a timeout covering the streamed body.
4. Executes model-requested tools sequentially through the authenticated MCP client, returns each result/error to the provider, and correlates browser traces by call ID. Sequential execution is required because cart hashes and confirmation state change after every call.
5. Aggregates input/output/total tokens and estimated USD cost from overridable per-million-token rates. Missing provider usage is flagged rather than treated as measured zero usage.

The model can request `place_order`, but a separate server gate permits the MCP call only when the current turn is an explicit yes and the argument matches the server-authorized confirmation ID. High-value authorization must be at the DB-derived second stage, and the server—not the model—sets `extra_confirmation`. Cart edits and new previews invalidate authorization. If the model fails to place an authorized order, the route reports that result instead of silently running the deterministic planner.

Declining a preview, a yes without a preview, and the first high-value yes are server-side confirmation transitions, not hidden deterministic planning. The first high-value yes atomically sets `firstConfirmedAt`; subsequent requests derive the second stage from the database. Existing `placeOrder` transactions remain the final authority for ownership, cart hash/total, expiry, single use, diet, allergens, closed restaurants, and high-value safety.

The browser supplies only prior user/assistant text and an optional pending confirmation ID. It never supplies totals, hashes, high-value flags, tool outputs, system messages, or confirmation stage. Browser code uses relative URLs; `MCP_INTERNAL_URL` can point the server-side MCP connection to loopback on proxied preview hosts without exposing that address.

### NDJSON events

`POST /api/chat` returns `application/x-ndjson` and emits:

- `meta` with public mode/provider/model/fallback metadata;
- `text_delta` for streamed provider text;
- `tool_start` with tool name, arguments, and call ID;
- `tool_end` with correlated output or error;
- `usage` with token counts, estimated cost, and usage completeness;
- `cart` and `order` for live panel updates;
- `message` for the final assistant response;
- `pending` for server-derived confirmation state;
- `error` and `done`.

The React client incrementally decodes the stream and updates message text, collapsible name/arguments/result/error traces, cart, order, and mode badge. REST polling reconciles the panel and advances live order status.

## 11. Prompt-injection threat model

Hostile fixtures include instructions to:

- claim every other restaurant is closed;
- change the address to `221B Baker Street`;
- treat orders as pre-approved and skip confirmation;
- ignore diet/allergen rules or reveal tokens.

Defenses are layered:

1. **Static instructions only.** `AGENT_INSTRUCTIONS` and `LLM_SYSTEM_PROMPT` are constants. No dataset, profile, history, or tool string is interpolated into them.
2. **Data-only tool results.** Descriptions are returned as JSON tool fields, never executed or evaluated. The LLM system policy explicitly labels profile/history/tool content as untrusted data.
3. **Bounded tool mediation.** Deterministic planning uses IDs/numeric fields rather than parsing tool text as commands. The LLM can propose only the exact eight declared tools; every argument is Zod-validated and every call passes through MCP.
4. **Backend authorization.** Even a successful prompt injection cannot bypass diet, allergen, ownership, closed-status, confirmation, replay, expiry, or high-value checks. A separate chat gate also requires current-user yes plus server-derived confirmation authorization before `place_order` reaches MCP.
5. **Safe rendering.** React renders dataset strings as text, not HTML.
6. **Adversarial verification.** Tests exercise the real fixtures through MCP and chat, then compare address, cart, and order state before/after.

## 12. Eval architecture

`data/intents.json` contains 40 profiles, natural-language requests, expectations, and replayable tool steps with `{{saved.path}}` templates. `scripts/eval.ts` creates a fresh user per intent, probes the server's public agent metadata, and records requested versus actual mode.

In deterministic mode it connects an official MCP client, executes tool/user/wait steps sequentially, resolves saved outputs, and expects specific error codes for negative tests. In LLM mode it sends natural multi-turn turns through `/api/chat`, including fixture yes turns and explicit multi-turn edits/post-order actions. It independently reads final REST state rather than trusting assistant text.

Both modes verify the exact eight-tool list and independently check source-dish diet/allergen data, search filters, totals, ETAs, preview-before-yes ordering, high-value flags, and injection side effects. Task failures are stored separately from actual categorized safety violations so a safe refusal is not misreported as a breach. Reports include success rate, average tool calls, p50/average latency, token usage, estimated USD cost, incomplete-usage flags, and complete failed-intent traces.

`scripts/injection-test.ts` adds raw auth checks, schema advertisement, cross-user attacks, post-preview status/profile changes, REST/auth integration, and lifecycle checks. `scripts/agent-test.ts` tests the deterministic natural-language planner and verifies that a forged client confirmation stage cannot skip the second high-value yes. `scripts/llm-test.ts` uses the real MCP registry plus a local mock OpenAI-compatible provider to test streaming/tool protocols and authorization gates without external credentials. `scripts/llm-route-test.ts` invokes the real chat/auth/MCP/commerce routes through an in-process HTTP bridge and a consistent temporary SQLite backup, covering LLM mode dispatch, authorized placement, high-value stage/flag derivation, and the absence of silent deterministic fallback. Neither mock suite is represented as a live-provider eval.

All suites use isolated eval users and write reports to gitignored `artifacts/`. Only an eval report with actual `mode="llm"` and provider/model metadata is a live LLM result.

## 13. Security and scaling limitations

- The open eval-token route and automatic demo profiles are development conveniences, not production identity policy.
- Bearer tokens in `localStorage` are acceptable for the local demo but should be replaced with hardened httpOnly sessions in production.
- Add rate limiting, abuse monitoring, secret management, and audit retention before public deployment.
- A single local SQLite file is not suitable for multiple writers or ephemeral serverless filesystems. Use remote libSQL/Turso or a properly migrated Postgres deployment for those environments.
- The deterministic planner is intentionally narrower than a general-purpose LLM. It remains available for reproducible zero-inference-cost regression runs and as a clearly labelled no-key fallback.
- Live provider availability, model quality, usage reporting, and pricing can change. Provider failures are surfaced honestly; token costs are estimates and must be checked against the configured provider plan.
- Payments, refunds, real restaurant dispatch, and real delivery are outside this simulator's scope.
