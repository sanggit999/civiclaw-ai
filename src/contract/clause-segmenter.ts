import { ContractCategory, ContractClause } from './types.js';
import { removeVietnameseDiacritics } from '../search/gap-queue.js';

/**
 * Bộ Phân đoạn Hợp đồng & Nhận diện Điều khoản
 * Áp dụng triết lý Ponytail: Tối giản, chạy siêu tốc < 1ms, không phụ thuộc thư viện bên ngoài.
 */
export class ClauseSegmenter {
  /**
   * Tự động nhận diện loại hợp đồng dựa trên tiêu đề và từ khóa nội dung
   */
  static detectCategory(text: string): ContractCategory {
    if (!text || typeof text !== 'string') {
      return 'general_civil';
    }

    const folded = removeVietnameseDiacritics(text.toLowerCase());

    // 1. Nhận diện Hợp đồng Lao động
    if (
      folded.includes('hop dong lao dong') ||
      folded.includes('thoa thuan thu viec') ||
      folded.includes('nguoi su dung lao dong') ||
      (folded.includes('tien luong') && folded.includes('thu viec')) ||
      folded.includes('thu viec')
    ) {
      return 'labor';
    }

    // 2. Nhận diện Hợp đồng Thuê nhà / Thuê phòng trọ
    if (
      folded.includes('thue nha') ||
      folded.includes('thue phong tro') ||
      folded.includes('thue can ho') ||
      folded.includes('ben cho thue') ||
      (folded.includes('tien thue') && folded.includes('dat coc'))
    ) {
      return 'rental';
    }

    // 3. Nhận diện Hợp đồng Vay nợ / Mượn tài sản
    if (
      folded.includes('vay tien') ||
      folded.includes('muon no') ||
      folded.includes('ben vay') ||
      (folded.includes('lai suat') && folded.includes('khoan vay'))
    ) {
      return 'civil_loan';
    }

    return 'general_civil';
  }

  /**
   * Phân tách văn bản hợp đồng thành danh sách các điều khoản độc lập
   */
  static segment(rawText: string, category?: ContractCategory): ContractClause[] {
    if (!rawText || !rawText.trim()) {
      return [];
    }

    const trimmed = rawText.trim();
    // Regex tìm các mốc "Điều X[:\.]?" hoặc không dấu "Dieu X[:\.]?" hỗ trợ số Ả Rập & La Mã
    const articleRegex = /(?:^|\n)\s*((?:Điều|Dieu)\s+(?:\d+|[IVXLCDMivxlcdm]+)[:\.]?[^\n]*)/gi;
    const matches: { index: number; fullMatch: string; title: string }[] = [];

    let match: RegExpExecArray | null;
    while ((match = articleRegex.exec(trimmed)) !== null) {
      matches.push({
        index: match.index,
        fullMatch: match[0],
        title: match[1].trim(),
      });
    }

    // Nếu không tìm thấy cấu trúc "Điều X", phân tách theo các khối đoạn văn bản (Paragraphs)
    if (matches.length === 0) {
      const paragraphs = trimmed
        .split(/\n\s*\n+/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);

      return paragraphs.map((para, idx) => ({
        id: `khoan-${idx + 1}`,
        title: `Đoạn ${idx + 1}`,
        text: para,
        category: this.classifyClauseContent(para),
        orderIndex: idx,
      }));
    }

    const clauses: ContractClause[] = [];

    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const startPos = current.index;
      const endPos = i + 1 < matches.length ? matches[i + 1].index : trimmed.length;

      const rawClauseText = trimmed.substring(startPos, endPos).trim();
      
      // Tách tiêu đề khỏi phần nội dung chi tiết
      const firstLineEnd = rawClauseText.indexOf('\n');
      let title = current.title;
      let bodyText = rawClauseText;

      if (firstLineEnd !== -1) {
        title = rawClauseText.substring(0, firstLineEnd).trim();
        bodyText = rawClauseText.substring(firstLineEnd + 1).trim();
      }

      // Trích xuất số điều để làm ID: "Điều 2: ..." -> "dieu-2" hoặc "Dieu II: ..." -> "dieu-ii"
      const numberMatch = /(?:Điều|Dieu)\s+(\d+|[IVXLCDMivxlcdm]+)/i.exec(title);
      const clauseId = numberMatch ? `dieu-${numberMatch[1].toLowerCase()}` : `dieu-${i + 1}`;

      const clauseCategory = this.classifyClauseContent(title, rawClauseText);

      clauses.push({
        id: clauseId,
        title,
        text: bodyText || rawClauseText,
        category: clauseCategory,
        orderIndex: i,
      });
    }

    return clauses;
  }

  /**
   * Phân loại nội dung điều khoản thành các nhóm nghiệp vụ chính.
   * Ưu tiên tiêu đề trước, sau đó tới toàn văn nội dung.
   */
  private static classifyClauseContent(titleOrContent: string, fullContent?: string): string {
    const foldedAll = removeVietnameseDiacritics(`${titleOrContent} ${fullContent || ''}`.toLowerCase());
    const foldedTitle = removeVietnameseDiacritics(titleOrContent.toLowerCase());

    // 1. Kiểm tra tiêu đề (Title Signal có độ tin cậy cao nhất)
    if (foldedTitle.includes('cham dut') || foldedTitle.includes('nghi viec') || foldedTitle.includes('thanh ly')) {
      return 'TERMINATION';
    }
    if (foldedTitle.includes('thu viec')) {
      return 'PROBATION';
    }
    if (foldedTitle.includes('gia thue') || foldedTitle.includes('tien thue')) {
      return 'RENTAL_PRICE';
    }
    if (foldedTitle.includes('dat coc') || foldedTitle.includes('tien coc')) {
      return 'DEPOSIT';
    }
    if (foldedTitle.includes('tien luong') || foldedTitle.includes('thu lao') || foldedTitle.includes('phu cap') || foldedTitle.includes('thu nhap')) {
      return 'COMPENSATION_SALARY';
    }
    if (foldedTitle.includes('ky luat') || foldedTitle.includes('xu ly vi pham')) {
      return 'DISCIPLINE_PENALTY';
    }
    if (foldedTitle.includes('thoi gio lam viec') || foldedTitle.includes('nghi ngoi') || foldedTitle.includes('ca lam viec')) {
      return 'WORKING_HOURS';
    }
    if (foldedTitle.includes('bao mat') || foldedTitle.includes('bi mat kinh doanh') || foldedTitle.includes('khong canh tranh')) {
      return 'CONFIDENTIALITY';
    }
    if (foldedTitle.includes('bao hiem xa hoi') || foldedTitle.includes('bhxh') || foldedTitle.includes('bhyt')) {
      return 'SOCIAL_INSURANCE';
    }

    // 2. Kiểm tra toàn văn nếu tiêu đề không rõ
    if (foldedAll.includes('cham dut hop dong') || foldedAll.includes('don phuong cham dut')) {
      return 'TERMINATION';
    }
    if (foldedAll.includes('thu viec')) {
      return 'PROBATION';
    }
    if (foldedAll.includes('dat coc') || foldedAll.includes('tien coc')) {
      return 'DEPOSIT';
    }
    if (foldedAll.includes('gia thue') || foldedAll.includes('tien thue')) {
      return 'RENTAL_PRICE';
    }
    if (foldedAll.includes('tien luong') || foldedAll.includes('thu lao') || foldedAll.includes('phu cap') || foldedAll.includes('luong')) {
      return 'COMPENSATION_SALARY';
    }
    if (foldedAll.includes('ky luat') || foldedAll.includes('phat tien') || foldedAll.includes('boi thuong')) {
      return 'DISCIPLINE_PENALTY';
    }
    if (foldedAll.includes('thoi gio lam viec') || foldedAll.includes('nghi ngoi') || foldedAll.includes('ca lam viec')) {
      return 'WORKING_HOURS';
    }
    if (foldedAll.includes('bao mat') || foldedAll.includes('bi mat kinh doanh') || foldedAll.includes('khong canh tranh')) {
      return 'CONFIDENTIALITY';
    }
    if (foldedAll.includes('bao hiem xa hoi') || foldedAll.includes('bhxh') || foldedAll.includes('bhyt')) {
      return 'SOCIAL_INSURANCE';
    }

    return 'GENERAL';
  }
}
