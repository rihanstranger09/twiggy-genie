import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export class McpToolError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = "McpToolError";
    this.code = code;
    this.details = details;
  }
}

type ToolContent = { type: string; text?: string };
type ToolResponse = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: ToolContent[];
};

export async function connectMcp(baseUrl: string | URL, token: string, clientName = "twiggy-genie-client") {
  const url = new URL("/mcp", baseUrl);
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: clientName, version: "1.0.0" }, { capabilities: {} });
  await client.connect(transport);

  return {
    client,
    transport,
    async call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const response = (await client.callTool({ name, arguments: args })) as ToolResponse;
      const text = response.content?.find((item) => item.type === "text")?.text;
      if (response.isError) {
        let code = "TOOL_ERROR";
        let message = text || `MCP tool ${name} failed`;
        let details: unknown;
        try {
          const parsed = JSON.parse(text || "{}") as {
            error?: { code?: string; message?: string; details?: unknown };
          };
          code = parsed.error?.code ?? code;
          message = parsed.error?.message ?? message;
          details = parsed.error?.details;
        } catch {
          // Non-JSON SDK validation errors are still surfaced as tool errors.
        }
        throw new McpToolError(code, message, details);
      }
      if (response.structuredContent) return response.structuredContent as T;
      if (text) return JSON.parse(text) as T;
      return {} as T;
    },
    async close() {
      await client.close();
    },
  };
}

export type McpConnection = Awaited<ReturnType<typeof connectMcp>>;
