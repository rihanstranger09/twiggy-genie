import { z } from "zod";
import { publicUser, requireUser } from "@/lib/auth";
import {
  isNo,
  isYes,
  runAgent,
  type AgentResult,
  type AgentStreamEvent,
  type PendingConfirmation,
} from "@/lib/agent";
import { prisma } from "@/lib/db";
import { AppError, asAppError } from "@/lib/errors";
import { bearerToken, jsonError, readJson } from "@/lib/http";
import { publicAgentConfig, resolveAgentConfig } from "@/lib/llm-config";
import { runLlmAgent, type ConfirmationAuthorization, type LlmHistoryMessage } from "@/lib/llm-agent";
import { connectMcp, McpToolError } from "@/lib/mcp-client";
import { parseData } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireUser(request);
    return Response.json({ agent: publicAgentConfig(resolveAgentConfig()) });
  } catch (error) {
    return jsonError(error);
  }
}

const chatInputSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  pending: z.object({
    confirmation_id: z.string().trim().min(1).max(100),
  }).nullable().optional(),
  // Only prior user/assistant text is accepted. Tool outputs and system
  // messages are never accepted from the browser.
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(4000),
  })).max(12).optional(),
});

async function serverPending(userId: string, input: z.infer<typeof chatInputSchema>["pending"]): Promise<PendingConfirmation | null> {
  if (!input) return null;
  const record = await prisma.confirmation.findFirst({
    where: { id: input.confirmation_id, userId },
  });
  if (!record || record.usedAt || record.expiresAt.getTime() <= Date.now()) return null;
  // Total, cart hash, high-value status, and spoken stage come from the DB,
  // never from the browser. The request contains only a confirmation ID, so
  // a client cannot skip the second high-value yes by asserting a stage.
  return {
    confirmation_id: record.id,
    cart_hash: record.cartHash,
    total: record.total,
    requires_extra_confirmation: record.requiresExtra,
    stage: record.requiresExtra && record.firstConfirmedAt ? "second" : "first",
  };
}

async function persistFirstHighValueYes(userId: string, confirmationId: string) {
  const updated = await prisma.confirmation.updateMany({
    where: { id: confirmationId, userId, usedAt: null, firstConfirmedAt: null, requiresExtra: true, expiresAt: { gt: new Date() } },
    data: { firstConfirmedAt: new Date() },
  });
  return updated.count;
}

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const input = parseData(chatInputSchema, await readJson(request));
    const pending = await serverPending(user.id, input.pending);
    const token = bearerToken(request)!;
    const agentConfig = resolveAgentConfig();
    const metadata = publicAgentConfig(agentConfig);
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: AgentStreamEvent) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        let connection: Awaited<ReturnType<typeof connectMcp>> | null = null;
        try {
          send({ type: "meta", ...metadata });
          // Browser requests always use relative URLs. On preview hosts, an
          // optional internal URL avoids a server-side public-host hairpin.
          connection = await connectMcp(process.env.MCP_INTERNAL_URL ?? new URL(request.url), token, "twiggy-genie-web");
          const baseContext = {
            connection,
            profile: publicUser(user),
            message: input.message,
            pending,
            emit: send,
          };
          const history: LlmHistoryMessage[] = (input.history ?? []).map((item) => ({
            role: item.role,
            content: item.content,
          }));
          let result: AgentResult;

          if (agentConfig.mode === "deterministic") {
            result = await runAgent(baseContext);
            if (
              isYes(input.message) &&
              pending?.requires_extra_confirmation &&
              pending.stage === "first" &&
              result.pending?.stage === "second" &&
              result.pending.confirmation_id === pending.confirmation_id
            ) {
              const updated = await persistFirstHighValueYes(user.id, pending.confirmation_id);
              if (updated !== 1) throw new AppError("CONFIRMATION_REQUIRED", "This confirmation is no longer available.", 409);
            }
          } else if (pending && isNo(input.message)) {
            // Confirmation decisions are server-side state transitions. The
            // deterministic planner is never used as a hidden LLM-mode fallback.
            result = { message: "Okay, I will not place that order. Your cart is unchanged.", pending: null };
          } else if (isYes(input.message) && !pending) {
            result = { message: "What would you like me to confirm? You can ask me to preview your cart first.", pending: null };
          } else if (isYes(input.message) && pending?.requires_extra_confirmation && pending.stage === "first") {
            // The first high-value yes only arms the second confirmation. No
            // model output or browser-supplied stage can advance this gate.
            const updated = await persistFirstHighValueYes(user.id, pending.confirmation_id);
            if (updated !== 1) throw new AppError("CONFIRMATION_REQUIRED", "This confirmation is no longer available.", 409);
            result = {
              message: `This order totals ₹${pending.total} and exceeds ₹2,000. Please reply yes once more for the second confirmation.`,
              pending: { ...pending, stage: "second" },
            };
          } else if (isYes(input.message) && pending) {
            const authorization: ConfirmationAuthorization = {
              confirmationId: pending.confirmation_id,
              extraConfirmation: pending.requires_extra_confirmation,
              stage: pending.stage,
            };
            // The model must request the authorized MCP call itself. If it does
            // not, report that turn honestly rather than silently running the
            // deterministic planner. placeOrder still rechecks every rule.
            result = await runLlmAgent({ ...baseContext, history, config: agentConfig, authorization });
          } else {
            result = await runLlmAgent({ ...baseContext, history, config: agentConfig });
          }
          send({ type: "message", message: result.message });
          send({ type: "pending", pending: result.pending ?? null });
        } catch (error) {
          if (error instanceof McpToolError) {
            send({ type: "error", error: { code: error.code, message: error.message, details: error.details } });
          } else {
            const appError = asAppError(error);
            send({ type: "error", error: { code: appError.code, message: appError.message, details: appError.details } });
          }
          send({ type: "pending", pending: null });
        } finally {
          if (connection) await connection.close().catch(() => undefined);
          send({ type: "done" });
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
