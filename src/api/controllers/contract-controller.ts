import { IncomingMessage, ServerResponse } from 'node:http';
import { ContractCategory } from '../../contract/types.js';
import { ContractLifecycleManager } from '../../contract/contract-lifecycle-manager.js';
import { VersionDiffEngine } from '../../contract/version-diff-engine.js';
import { ContractVersion, DuplicateContentError, IContractVersionStore } from '../../contract/version-types.js';
import { parseJsonBody, sendError, sendJson } from '../types.js';

export interface AuditContractRequestBody {
  documentId?: string;
  title?: string;
  category?: ContractCategory;
  contractType?: string;
  content?: string;
  contractText?: string;
  fileName?: string;
  fileType?: string;
}

const CONTRACT_TYPE_ALIAS: Record<string, ContractCategory> = {
  LABOR: 'labor',
  RENTAL: 'rental',
  CIVIL: 'civil_loan',
  CIVIL_LOAN: 'civil_loan',
  GENERAL_CIVIL: 'general_civil',
};

function resolveContractCategory(rawCategory?: string, rawContractType?: string): ContractCategory | undefined {
  const candidate = (rawCategory || rawContractType || '').trim();
  if (!candidate) return undefined;
  const upper = candidate.toUpperCase();
  if (CONTRACT_TYPE_ALIAS[upper]) return CONTRACT_TYPE_ALIAS[upper];
  const lower = candidate.toLowerCase() as ContractCategory;
  if (['labor', 'rental', 'civil_loan', 'general_civil'].includes(lower)) return lower;
  return undefined;
}

function isOptionalString(val: unknown): val is string | undefined {
  return val === undefined || val === null || typeof val === 'string';
}

/**
 * Controller xử lý thẩm định hợp đồng, quản lý phiên bản và lịch sử đối soát
 */
export class ContractController {
  constructor(
    private lifecycleManager: ContractLifecycleManager,
    private versionStore?: IContractVersionStore
  ) {}

  /**
   * Endpoint: POST /api/v1/contracts/audit
   */
  async handleAudit(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let body: AuditContractRequestBody;
    try {
      body = await parseJsonBody<AuditContractRequestBody>(req);
    } catch {
      sendError(res, 400, 'BAD_REQUEST', 'Payload JSON không hợp lệ.');
      return;
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      sendError(res, 400, 'BAD_REQUEST', 'Payload JSON không hợp lệ.');
      return;
    }

    const rawContent = body.content ?? body.contractText;
    if (typeof rawContent !== 'string' || !rawContent.trim()) {
      sendError(res, 400, 'BAD_REQUEST', 'Trường "content" (nội dung hợp đồng) phải là chuỗi không rỗng.');
      return;
    }

    if (
      !isOptionalString(body.category) ||
      !isOptionalString(body.contractType) ||
      !isOptionalString(body.documentId) ||
      !isOptionalString(body.title) ||
      !isOptionalString(body.fileName) ||
      !isOptionalString(body.fileType)
    ) {
      sendError(res, 400, 'BAD_REQUEST', 'Các trường metadata (category, documentId, title, fileName, fileType) phải là chuỗi.');
      return;
    }

    try {
      const result = await this.lifecycleManager.uploadAndAudit({
        documentId: body.documentId?.trim() || undefined,
        title: body.title?.trim() || undefined,
        category: resolveContractCategory(body.category, body.contractType),
        fileBuffer: rawContent,
        fileName: body.fileName?.trim() || 'contract.txt',
        fileType: body.fileType?.trim() || 'txt',
      });

      sendJson(res, 200, {
        success: true,
        data: result,
      });
    } catch (err: unknown) {
      if (err instanceof DuplicateContentError) {
        sendError(
          res,
          409,
          'DUPLICATE_CONTENT_ERROR',
          err.message || 'Nội dung tài liệu trùng khớp hoàn toàn với phiên bản trước đó.'
        );
        return;
      }

      const message = err instanceof Error ? err.message : 'Lỗi thẩm định hợp đồng';
      if (message.includes('không tồn tại')) {
        sendError(res, 404, 'DOCUMENT_NOT_FOUND', message);
        return;
      }

      sendError(res, 500, 'CONTRACT_AUDIT_ERROR', message);
    }
  }

  /**
   * Endpoint: GET /api/v1/contracts/versions?documentId=...
   */
  async handleListVersions(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', 'http://localhost');
    const documentId = url.searchParams.get('documentId');

    if (!documentId) {
      sendError(res, 400, 'BAD_REQUEST', 'Tham số truy vấn "documentId" là bắt buộc.');
      return;
    }

    if (!this.versionStore) {
      sendError(res, 501, 'NOT_IMPLEMENTED', 'VersionStore chưa được cấu hình cho Controller này.');
      return;
    }

    try {
      const versions = await this.versionStore.listVersions(documentId);
      sendJson(res, 200, {
        success: true,
        data: {
          documentId,
          totalVersions: versions.length,
          versions,
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Lỗi truy vấn lịch sử phiên bản';
      sendError(res, 500, 'LIST_VERSIONS_ERROR', message);
    }
  }

  /**
   * Endpoint: GET /api/v1/contracts/compare?documentId=...&v1=...&v2=...
   * So sánh biến thiên rủi ro pháp lý giữa 2 phiên bản hợp đồng (mặc định: 2 phiên bản mới nhất)
   */
  async handleCompareVersions(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', 'http://localhost');
    const documentId = (url.searchParams.get('documentId') || '').trim();
    const rawV1 = url.searchParams.get('v1');
    const rawV2 = url.searchParams.get('v2');

    if (!documentId) {
      sendError(res, 400, 'BAD_REQUEST', 'Tham số truy vấn "documentId" là bắt buộc.');
      return;
    }

    const parseVersionParam = (raw: string | null, label: string): number | undefined | null => {
      if (raw === null || raw.trim() === '') return undefined;
      const num = Number(raw);
      if (!Number.isInteger(num) || num < 1) {
        sendError(res, 400, 'BAD_REQUEST', `Tham số "${label}" phải là số nguyên dương.`);
        return null;
      }
      return num;
    };

    const parsedV1 = parseVersionParam(rawV1, 'v1');
    if (parsedV1 === null) return;
    const parsedV2 = parseVersionParam(rawV2, 'v2');
    if (parsedV2 === null) return;

    if (!this.versionStore) {
      sendError(res, 501, 'NOT_IMPLEMENTED', 'VersionStore chưa được cấu hình cho Controller này.');
      return;
    }

    try {
      const doc = await this.versionStore.getDocument(documentId);
      if (!doc) {
        sendError(res, 404, 'DOCUMENT_NOT_FOUND', `Hồ sơ hợp đồng "${documentId}" không tồn tại.`);
        return;
      }

      let prevVersion: ContractVersion | null = null;
      let currVersion: ContractVersion | null = null;

      if (parsedV1 !== undefined && parsedV2 !== undefined) {
        prevVersion = await this.versionStore.getVersion(documentId, parsedV1);
        currVersion = await this.versionStore.getVersion(documentId, parsedV2);
        if (!prevVersion || !currVersion) {
          sendError(
            res,
            404,
            'VERSION_NOT_FOUND',
            `Không tìm thấy đủ phiên bản v${parsedV1} và v${parsedV2} cho hồ sơ "${documentId}".`
          );
          return;
        }
      } else {
        const versions = (await this.versionStore.listVersions(documentId)).sort(
          (a, b) => a.versionNumber - b.versionNumber
        );
        if (versions.length < 2) {
          sendError(
            res,
            400,
            'INSUFFICIENT_VERSIONS',
            'Hồ sơ hợp đồng cần ít nhất 2 phiên bản để thực hiện so sánh Diff.'
          );
          return;
        }
        prevVersion =
          parsedV1 !== undefined
            ? versions.find((v) => v.versionNumber === parsedV1) || null
            : versions[versions.length - 2];
        currVersion =
          parsedV2 !== undefined
            ? versions.find((v) => v.versionNumber === parsedV2) || null
            : versions[versions.length - 1];

        if (!prevVersion || !currVersion) {
          sendError(res, 404, 'VERSION_NOT_FOUND', 'Không tìm thấy phiên bản được yêu cầu để so sánh.');
          return;
        }
        if (prevVersion.versionNumber === currVersion.versionNumber) {
          sendError(
            res,
            400,
            'SAME_VERSION',
            `Không thể so sánh phiên bản v${prevVersion.versionNumber} với chính nó. Vui lòng truyền đủ cặp v1, v2 khác nhau.`
          );
          return;
        }
      }

      const comparison = VersionDiffEngine.compareVersions(prevVersion, currVersion);
      sendJson(res, 200, {
        success: true,
        data: {
          documentId: doc.id,
          documentTitle: doc.title,
          previousVersion: prevVersion.versionNumber,
          currentVersion: currVersion.versionNumber,
          comparison,
        },
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Lỗi so sánh phiên bản hợp đồng';
      sendError(res, 500, 'COMPARE_VERSIONS_ERROR', message);
    }
  }
}
