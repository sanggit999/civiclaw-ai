import { IncomingMessage, ServerResponse } from 'node:http';
import { IContextualRagPipeline } from '../../session/pipeline.js';
import { parseJsonBody, sendError, sendInternalError, sendJson } from '../types.js';
import { SseStreamWriter } from '../sse-writer.js';

export interface ChatRequestBody {
  query: string;
  sessionId?: string;
  domain?: string;
}

/**
 * Đọc body chat tại trust boundary: chỉ lấy các trường cho phép và kiểm tra kiểu.
 * Trả null nếu đã gửi lỗi 400. Ngưỡng tin cậy không nhận từ client.
 */
async function readChatInput(
  req: IncomingMessage,
  res: ServerResponse
): Promise<ChatRequestBody | null> {
  const body = (await parseJsonBody<Record<string, unknown> | null>(req)) ?? {};
  const { query, sessionId, domain } = body;

  for (const [field, value] of Object.entries({ query, sessionId, domain })) {
    if (value !== undefined && value !== null && typeof value !== 'string') {
      sendError(res, 400, 'BAD_REQUEST', `Trường "${field}" phải là chuỗi ký tự.`);
      return null;
    }
  }
  if (typeof query !== 'string' || !query.trim()) {
    sendError(res, 400, 'BAD_REQUEST', 'Trường "query" không được để trống.');
    return null;
  }

  return {
    query,
    sessionId: typeof sessionId === 'string' ? sessionId : '',
    domain: typeof domain === 'string' ? domain : undefined,
  };
}

/**
 * Controller xử lý hỏi đáp pháp lý qua REST và Server-Sent Events (SSE) Streaming
 */
export class ChatController {
  constructor(private ragPipeline: IContextualRagPipeline) {}

  /**
   * Endpoint REST: POST /api/v1/chat
   */
  async handleChat(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readChatInput(req, res);
    if (!body) return;

    try {
      const result = await this.ragPipeline.chat({
        sessionId: body.sessionId ?? '',
        query: body.query.trim(),
        domain: body.domain,
      });

      sendJson(res, 200, {
        success: true,
        data: result,
      });
    } catch (err: unknown) {
      sendInternalError(res, 'RAG_PIPELINE_ERROR', err);
    }
  }

  /**
   * Endpoint Streaming: POST /api/v1/chat/stream
   */
  async handleChatStream(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readChatInput(req, res);
    if (!body) return;

    const sse = new SseStreamWriter(res);

    try {
      // 1. Báo tiến trình khởi tạo ngay lập tức, đồng thời chuyển tiếp các phase thực tế từ Pipeline & Agent
      sse.sendProgress('CONDENSING', 'Đang phân tích và tái tạo ngữ cảnh câu hỏi...');

      const result = await this.ragPipeline.chat({
        sessionId: body.sessionId ?? '',
        query: body.query.trim(),
        domain: body.domain,
        onProgress: ({ phase, message }) => {
          sse.sendProgress(phase, message);
        },
      });

      // 2. Phát câu hỏi độc lập (nếu có tái tạo)
      if (result.standaloneQuery && result.standaloneQuery !== body.query) {
        sse.sendEvent('query_condensed', {
          originalQuery: body.query,
          standaloneQuery: result.standaloneQuery,
        });
      }

      // 3. Phát danh sách trích dẫn căn cứ pháp luật
      sse.sendEvent('citations', result.citations);

      // Phát danh sách chủ đề định hướng tương tác nếu có
      if (result.guidedTopics && result.guidedTopics.length > 0) {
        sse.sendEvent('guided_topics', result.guidedTopics);
      }

      // 4. Stream từng phần câu trả lời (token streaming mô phỏng câu trả lời hoàn chỉnh)
      const answer = result.answer;
      // Chia thành các chunks nhỏ (khoảng 20 ký tự) để mô phỏng streaming mượt mà ra giao diện
      const chunkSize = 20;
      for (let i = 0; i < answer.length; i += chunkSize) {
        if (sse.isDisconnected()) {
          // Client đã đóng tab / ngắt kết nối giữa chừng, dừng stream ngay lập tức
          break;
        }
        const chunk = answer.slice(i, i + chunkSize);
        sse.sendToken(chunk);
      }

      // 5. Phát sự kiện hoàn tất (done) kèm thoughtTrace của Agent
      sse.sendEvent('done', {
        sessionId: result.sessionId,
        standaloneQuery: result.standaloneQuery,
        isCondensed: result.isCondensed,
        answer: result.answer,
        isGrounded: result.isGrounded,
        confidenceScore: result.confidenceScore,
        domain: result.domain,
        guidedTopics: result.guidedTopics,
        decision: result.decision,
        thoughtTrace: result.thoughtTrace,
        metadata: {
          timestamp: new Date().toISOString(),
          ...(result.metadata || {}),
        },
      });

      sse.close();
    } catch (err: any) {
      sse.sendError(err);
    }
  }
}
