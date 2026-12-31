import { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { GatewaySecurityOptions } from './security-middleware.js';

/**
 * Cấu hình của API Gateway
 */
export interface GatewayConfig {
  port?: number;
  host?: string;
  corsOrigins?: string[];
  enableSse?: boolean;
  requestTimeoutMs?: number;
  security?: GatewaySecurityOptions;
}

/**
 * Định nghĩa hàm xử lý Route trong Gateway
 */
export type RouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  params?: Record<string, string>
) => Promise<void> | void;

/**
 * Chuẩn hóa lỗi hệ thống (Standard Error Envelope)
 */
export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    statusCode: number;
    details?: unknown;
  };
}

/**
 * Giới hạn kích thước payload tối đa (10MB) phòng chống OOM DoS
 */
export const MAX_BODY_SIZE_BYTES = 10 * 1024 * 1024;

/** Thông báo chung cho mọi lỗi 500; chi tiết lỗi chỉ nằm trong log máy chủ */
export const INTERNAL_ERROR_MESSAGE = 'Hệ thống gặp sự cố. Vui lòng thử lại sau.';

/** Body client gửi không phải JSON hợp lệ (router đổi thành 400) */
export class InvalidJsonError extends Error {}

/**
 * Helper đọc toàn bộ JSON body từ IncomingMessage
 */
export async function parseJsonBody<T = any>(req: IncomingMessage, maxBytes = MAX_BODY_SIZE_BYTES): Promise<T> {
  return new Promise((resolve, reject) => {
    let body = '';
    let bytesReceived = 0;

    req.on('data', (chunk) => {
      bytesReceived += chunk.length;
      if (bytesReceived > maxBytes) {
        req.destroy();
        reject(new Error(`Payload vượt quá giới hạn tối đa cho phép (${maxBytes} bytes).`));
        return;
      }
      body += chunk.toString();
    });
    req.on('end', () => {
      if (!body.trim()) {
        resolve({} as T);
        return;
      }
      try {
        const parsed = JSON.parse(body);
        resolve(parsed);
      } catch (err: any) {
        reject(new InvalidJsonError(`JSON không hợp lệ: ${err.message}`));
      }
    });
    req.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Helper gửi JSON Response chuẩn
 */
export function sendJson(
  res: ServerResponse,
  statusCode: number,
  data: unknown,
  extraHeaders?: Record<string, string>
): void {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload).toString(),
    ...extraHeaders,
  });
  res.end(payload);
}

/**
 * Helper gửi lỗi chuẩn
 */
export function sendError(
  res: ServerResponse,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): void {
  sendJson(res, statusCode, {
    success: false,
    error: {
      code,
      message,
      statusCode,
      details,
    },
  });
}

/**
 * Trả lỗi 500 không lộ chi tiết nội bộ: log lỗi gốc kèm requestId để tra cứu
 */
export function sendInternalError(res: ServerResponse, code: string, error: unknown): void {
  // Router đã đặt X-Request-Id; sinh mới khi handler được gọi ngoài router
  const header = res.getHeader?.('X-Request-Id');
  const requestId = typeof header === 'string' ? header : randomUUID();
  console.error(`[Gateway] [${requestId}] ${code}:`, error);
  sendError(res, 500, code, INTERNAL_ERROR_MESSAGE, { requestId });
}

export const DEFAULT_APP_MAX_QUERY_LENGTH = 2000;

/** Độ dài câu hỏi tối đa khi gọi bằng khoá app (GATEWAY_APP_MAX_QUERY_LENGTH) */
export function appMaxQueryLength(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.GATEWAY_APP_MAX_QUERY_LENGTH);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_APP_MAX_QUERY_LENGTH;
}

export function appQueryTooLongMessage(max: number): string {
  return `Câu hỏi quá dài, tối đa ${max} ký tự.`;
}
