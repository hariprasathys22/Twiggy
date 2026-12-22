import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Router } from "express";
import { createTwiggyMcpServer } from "../mcp/twiggyMcpServer.js";
import type { CommerceService } from "../services/commerceService.js";

/**
 * Stateless Streamable HTTP MCP endpoint (/mcp).
 * Expects requireAuth middleware to have already verified req.auth.userId.
 */
export function createMcpRouter(commerceService: CommerceService): Router {
  const router = Router();

  router.post("/", async (req, res, next) => {
    const userId = req.auth!.userId;
    const mcpServer = createTwiggyMcpServer({ userId, commerceService });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void mcpServer.close();
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(
        req as unknown as Parameters<typeof transport.handleRequest>[0],
        res,
        req.body
      );
    } catch (err) {
      next(err);
    }
  });

  router.all("/", (_req, res) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Use POST /mcp for stateless Streamable HTTP.",
      },
      id: null,
    });
  });

  return router;
}
