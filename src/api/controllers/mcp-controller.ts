import { IncomingMessage, ServerResponse } from 'node:http';
import { CivicLawMcpHandler } from '../../mcp/civiclaw-mcp-handler.js';
import { JsonRpcRequest } from '../../mcp/types.js';
import { parseJsonBody, sendError, sendJson } from '../types.js';

/**
 * Controller tiếp nhận MCP JSON-RPC 2.0 qua HTTP (POST /mcp)
 */
export class McpController {
  constructor(private mcpHandler: CivicLawMcpHandler) {}

  async handleRpc(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let body: JsonRpcRequest;
    try {
      body = await parseJsonBody<JsonRpcRequest>(req);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'JSON không hợp lệ.';
      sendError(res, 400, 'INVALID_JSON', msg);
      return;
    }

    const rpcResponse = await this.mcpHandler.handleJsonRpc(body);
    if (rpcResponse === null) {
      res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end();
      return;
    }

    sendJson(res, 200, rpcResponse);
  }
}
