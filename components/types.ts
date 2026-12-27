export type { PublicUser } from "@/lib/auth";
export type { CartOutput, OrderOutput, DishOutput } from "@/lib/schemas";
export type { PendingConfirmation, AgentStreamEvent, TokenUsage } from "@/lib/agent";
export type { PublicAgentConfig as AgentMetadata } from "@/lib/llm-config";

export type ToolCall = {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  output?: unknown;
  error?: { code: string; message: string };
  status: "running" | "done" | "error";
  startedAt: number;
  durationMs?: number;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  toolCalls: ToolCall[];
  streaming?: boolean;
  isError?: boolean;
};
