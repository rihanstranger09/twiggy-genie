import type { AgentStreamEvent, PendingConfirmation, TokenUsage } from "@/lib/agent";
import type { PublicAgentConfig } from "@/lib/llm-config";
import type { LlmHistoryMessage } from "@/lib/llm-agent";

export type ChatTurn = {
  events: AgentStreamEvent[];
  message: string;
  pending: PendingConfirmation | null;
  meta: PublicAgentConfig | null;
  usage: TokenUsage | null;
  error: { code: string; message: string; details?: unknown } | null;
};

export type ChatTurnOptions = {
  pending?: PendingConfirmation | null;
  history?: LlmHistoryMessage[];
  onEvent?: (event: AgentStreamEvent) => void;
};

/** Server-side/eval client for the same NDJSON stream used by the browser. */
export async function chatTurn(
  baseUrl: string | URL,
  token: string,
  message: string,
  options: ChatTurnOptions = {},
): Promise<ChatTurn> {
  const response = await fetch(new URL("/api/chat", baseUrl), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      pending: options.pending ? { confirmation_id: options.pending.confirmation_id } : null,
      history: options.history ?? [],
    }),
  });
  const text = await response.text();
  if (!response.ok) {
    let body: any = {};
    try { body = JSON.parse(text); } catch { /* use the raw text below */ }
    throw new Error(body?.error?.message ?? `Chat returned ${response.status}: ${text.slice(0, 500)}`);
  }

  const events: AgentStreamEvent[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const event = JSON.parse(line) as AgentStreamEvent;
    events.push(event);
    options.onEvent?.(event);
  }
  const metaEvent = events.find((event) => event.type === "meta");
  const messageEvent = [...events].reverse().find((event) => event.type === "message");
  const pendingEvent = [...events].reverse().find((event) => event.type === "pending");
  const usageEvent = [...events].reverse().find((event) => event.type === "usage");
  const errorEvent = [...events].reverse().find((event) => event.type === "error");
  const streamedText = events.filter((event) => event.type === "text_delta").map((event) => event.delta).join("");
  return {
    events,
    message: messageEvent?.type === "message" ? messageEvent.message : streamedText,
    pending: pendingEvent?.type === "pending" ? pendingEvent.pending : null,
    meta: metaEvent?.type === "meta" ? {
      mode: metaEvent.mode,
      provider: metaEvent.provider,
      model: metaEvent.model,
      fallbackReason: metaEvent.fallbackReason,
    } : null,
    usage: usageEvent?.type === "usage" ? usageEvent.usage : null,
    error: errorEvent?.type === "error" ? errorEvent.error : null,
  };
}
