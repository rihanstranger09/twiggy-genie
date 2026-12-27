import { NextResponse } from "next/server";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerToken } from "@/lib/http";
import { userForToken } from "@/lib/auth";
import { createMcpServer } from "@/lib/mcp-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authenticatedUser(request: Request) {
  const token = bearerToken(request);
  if (!token) return { error: NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Bearer token required." } }, { status: 401 }) };
  const user = await userForToken(token);
  if (!user) return { error: NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Invalid or expired bearer token." } }, { status: 401 }) };
  return { token, user };
}

export async function POST(request: Request) {
  const auth = await authenticatedUser(request);
  if ("error" in auth) return auth.error;

  // A fresh server and transport per request prevent cross-user state and make
  // the endpoint safe for serverless/horizontal deployments.
  const server = createMcpServer(auth.user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    keepAliveMs: 0,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request, {
      authInfo: {
        token: auth.token,
        clientId: auth.user.id,
        scopes: ["commerce:read", "commerce:write"],
        extra: { userId: auth.user.id },
      },
    });
  } catch (error) {
    console.error("MCP request failed", error);
    return NextResponse.json(
      { jsonrpc: "2.0", error: { code: -32603, message: "Internal MCP server error" }, id: null },
      { status: 500 },
    );
  } finally {
    await server.close().catch(() => undefined);
  }
}

async function noStandaloneStream(request: Request) {
  const auth = await authenticatedUser(request);
  if ("error" in auth) return auth.error;
  return NextResponse.json(
    { error: { code: "METHOD_NOT_ALLOWED", message: "Use Streamable HTTP POST; standalone SSE streams are not offered." } },
    { status: 405, headers: { Allow: "POST" } },
  );
}

export const GET = noStandaloneStream;
export const DELETE = noStandaloneStream;
