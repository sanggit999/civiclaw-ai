import { IncomingMessage, ServerResponse } from 'node:http';
import { IContextualRagPipeline } from '../../session/pipeline.js';
import { isAppClient } from '../security-middleware.js';
import {
  appMaxQueryLength,
  appQueryTooLongMessage,
  parseJsonBody,
  sendError,
  sendInternalError,
  sendJson,
} from '../types.js';
import { SseStreamWriter } from '../sse-writer.js';
import { RegexCitationVerifier } from '../../rag/citation-verifier.js';

export interface ChatRequestBody {
  query: string;
  sessionId?: string;
  domain?: string;
}

/** Thay cho câu trả lời có trích dẫn không kiểm chứng được khi gửi ra app */
const UNVERIFIED_ANSWER_MESSAGE =
  'Chưa đủ căn cứ pháp lý đã kiểm chứng để trả lời câu hỏi này. Vui lòng hỏi cụ thể hơn hoặc tra cứu văn bản gốc.';

const citationVerifier = new RegexCitationVerifier();

/** Chế độ trả lời bằng cách tra cứu luật: phải có trích dẫn mới tính là có căn cứ */
const LAW_SEARCH_MODES = new Set(['SEARCH_LEGAL_CODE', 'MULTI_QUERY_SYNTHESIS']);

/** Nguồn tóm tắt lĩnh vực là chữ viết sẵn, không phải nguyên văn điều luật */
const SUMMARY_SOURCE_PREFIX = 'landscape-';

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

  const maxLength = appMaxQueryLength();
  if (isAppClient(req) && query.trim().length > maxLength) {
    sendError(res, 400, 'BAD_REQUEST', appQueryTooLongMessage(maxLength));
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

      // Khách app là người dùng công khai: không công cụ hợp đồng, không dữ liệu nội bộ
      const fromApp = isAppClient(req);
      const result = await this.ragPipeline.chat({
        sessionId: body.sessionId ?? '',
        query: body.query.trim(),
        domain: body.domain,
        allowContractTools: !fromApp,
        onProgress: ({ phase, message }) => {
          sse.sendProgress(phase, message);
        },
      });

      // Bộ kiểm chứng coi "không có trích dẫn nào" là hợp lệ; với app thì tra cứu luật như vậy là thiếu căn cứ
      const uncited =
        fromApp &&
        LAW_SEARCH_MODES.has(String(result.metadata?.agentMode)) &&
        result.citations.length === 0;
      const isGrounded = result.isGrounded && !uncited;

      const citations = isGrounded ? result.citations : [];
      const verifiedSources = isGrounded
        ? (result.verifiedSources ?? [])
            .filter((source) => !(fromApp && source.id.startsWith(SUMMARY_SOURCE_PREFIX)))
            .map(({ id, fullReference, docNumber, content }) => ({
              id,
              fullReference,
              docNumber,
              content,
            }))
        : [];
      const unverified =
        fromApp &&
        !isGrounded &&
        ((uncited && result.isGrounded) ||
          !citationVerifier.verify(result.answer, result.verifiedSources ?? []).isValid);
      const answer = unverified ? UNVERIFIED_ANSWER_MESSAGE : result.answer;

      if (!fromApp) {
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
      }

      // 4. Stream từng phần câu trả lời (token streaming mô phỏng câu trả lời hoàn chỉnh)
      // Chia thành các chunks nhỏ (khoảng 20 ký tự) để mô phỏng streaming mượt mà ra giao diện
      const chunkSize = 20;
      for (let i = 0; i < answer.length; i += chunkSize) {
        if (sse.isDisconnected()) {
          // Client đã đóng tab / ngắt kết nối giữa chừng, dừng stream ngay lập tức
          break;
        }
        sse.sendToken(answer.slice(i, i + chunkSize));
      }

      // 5. Phát sự kiện hoàn tất. App chỉ cần đọc sự kiện này: trích dẫn kèm nguyên văn để bấm xem
      sse.sendEvent('done', {
        sessionId: result.sessionId,
        answer,
        isGrounded,
        citations,
        verifiedSources,
        ...(fromApp
          ? {}
          : {
              standaloneQuery: result.standaloneQuery,
              isCondensed: result.isCondensed,
              confidenceScore: result.confidenceScore,
              domain: result.domain,
              guidedTopics: result.guidedTopics,
              decision: result.decision,
              thoughtTrace: result.thoughtTrace,
              metadata: {
                timestamp: new Date().toISOString(),
                ...(result.metadata || {}),
              },
            }),
      });

      sse.close();
    } catch (err: any) {
      sse.sendError(err);
    }
  }
}
