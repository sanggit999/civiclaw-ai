import { LimitCheckResult } from './types.js';
import { StatutoryLimitRule } from './policy-types.js';
import { removeVietnameseDiacritics } from '../search/gap-queue.js';

function formatLimitMessage(
  template: string | undefined,
  fallback: string,
  vars: { value?: string; threshold: string; citation: string }
): string {
  const raw = template ?? fallback;
  return raw
    .replace(/\{value\}/g, vars.value ?? '')
    .replace(/\{threshold\}/g, vars.threshold)
    .replace(/\{citation\}/g, vars.citation);
}

/**
 * Công cụ Kiểm tra Ngưỡng Luật định (Statutory Limit Checker)
 * Thuần túy kiểm tra dựa trên cấu hình quy tắc động (StatutoryLimitRule[]),
 * không hardcode số ngày hay tên điều luật trong thân hàm.
 */
export class StatutoryLimitChecker {
  /**
   * Kiểm tra thời gian thử việc theo quy tắc cấu hình động
   */
  static checkLaborProbation(text: string, rule?: StatutoryLimitRule): LimitCheckResult {
    const folded = removeVietnameseDiacritics(text.toLowerCase());
    const thresholdDays = rule?.threshold ?? 60;
    const citation = rule?.statutoryCitation ?? 'Khoản 2 Điều 25 Bộ luật Lao động 2019';

    // Neo chặt chẽ vào từ khóa "thử việc" (hỗ trợ cả tiếng Việt có dấu & không dấu)
    const probationRegex = /(?:thoi\s+gian\s+)?thu\s+viec[^.\n\d]{0,35}?(\d+)\s*(ngay|thang)/gi;

    let match: RegExpExecArray | null;
    let maxProbationDays = 0;

    while ((match = probationRegex.exec(folded)) !== null) {
      const num = parseInt(match[1], 10);
      const unit = match[2].toLowerCase();
      const days = unit === 'thang' ? num * 30 : num;
      if (days > maxProbationDays) {
        maxProbationDays = days;
      }
    }

    if (maxProbationDays > thresholdDays) {
      return {
        isViolation: true,
        riskLevel: 'RED_ILLEGAL',
        statutoryCitation: citation,
        reason: formatLimitMessage(
          rule?.reasonTemplate,
          `Thời gian thử việc phát hiện (${maxProbationDays} ngày) vượt quá mức tối đa không quá ${thresholdDays} ngày theo quy định tại ${citation}.`,
          { value: maxProbationDays.toString(), threshold: thresholdDays.toString(), citation }
        ),
        suggestedWording: formatLimitMessage(
          rule?.suggestedWordingTemplate,
          `Đề nghị sửa đổi thời gian thử việc thành tối đa không quá ${thresholdDays} ngày theo quy định tại ${citation}.`,
          { threshold: thresholdDays.toString(), citation }
        ),
      };
    }

    return {
      isViolation: false,
      riskLevel: 'GREEN_SAFE',
      statutoryCitation: citation,
      reason: 'Thời gian thử việc nằm trong giới hạn luật định an toàn.',
    };
  }

  /**
   * Kiểm tra mức lương thử việc tối thiểu (mặc định 85% lương chính thức - Điều 26 BLLĐ 2019)
   */
  static checkProbationSalaryMin(text: string, rule?: StatutoryLimitRule): LimitCheckResult {
    const folded = removeVietnameseDiacritics(text.toLowerCase());
    const thresholdPercent = rule?.threshold ?? 85;
    const citation = rule?.statutoryCitation ?? 'Điều 26 Bộ luật Lao động 2019';

    // Neo vào cụm lương thử việc hoặc tỷ lệ % mức lương chính thức, tránh khớp nhầm thuế/phụ cấp
    const salaryRegex =
      /(?:muc\s+luong|tien\s+luong|luong)(?:\s+trong\s+thoi\s+gian)?(?:\s+thu\s+viec)?[^.\n%\d]{0,28}?(?:bang|it\s+nhat|toi\s+thieu|la|=|:)?\s*(\d+(?:[\.,]\d+)?)\s*%\s*(?:muc\s+luong|luong|tien\s+luong)?/gi;

    let match: RegExpExecArray | null;
    let lowestPercent: number | null = null;

    while ((match = salaryRegex.exec(folded)) !== null) {
      const fullSnippet = match[0];
      if (/(?:thue|bao\s+hiem|bhxh|bhyt|khau\s+tru)/.test(fullSnippet)) continue;
      const val = parseFloat(match[1].replace(',', '.'));
      if (lowestPercent === null || val < lowestPercent) {
        lowestPercent = val;
      }
    }

    if (lowestPercent !== null && lowestPercent < thresholdPercent) {
      return {
        isViolation: true,
        riskLevel: 'RED_ILLEGAL',
        statutoryCitation: citation,
        reason: formatLimitMessage(
          rule?.reasonTemplate,
          `Tiền lương thử việc (${lowestPercent}% mức lương chính thức) thấp hơn mức tối thiểu ${thresholdPercent}% theo quy định tại ${citation}.`,
          { value: lowestPercent.toString(), threshold: thresholdPercent.toString(), citation }
        ),
        suggestedWording: formatLimitMessage(
          rule?.suggestedWordingTemplate,
          `Đề nghị điều chỉnh tiền lương trong thời gian thử việc ít nhất bằng ${thresholdPercent}% mức lương của công việc đó theo ${citation}.`,
          { threshold: thresholdPercent.toString(), citation }
        ),
      };
    }

    return {
      isViolation: false,
      riskLevel: 'GREEN_SAFE',
      statutoryCitation: citation,
      reason: 'Mức lương thử việc phù hợp quy định.',
    };
  }

  /**
   * Kiểm tra thời hạn báo trước tối thiểu khi đơn phương chấm dứt hợp đồng thuê nhà ở (mặc định 30 ngày - Khoản 4 Điều 172 Luật Nhà ở 2023)
   */
  static checkRentalNoticeDays(text: string, rule?: StatutoryLimitRule): LimitCheckResult {
    const folded = removeVietnameseDiacritics(text.toLowerCase());
    const thresholdDays = rule?.threshold ?? 30;
    const citation = rule?.statutoryCitation ?? 'Khoản 4 Điều 172 Luật Nhà ở 2023';

    const hasNoticeContext =
      /(?:don\s+phuong\s+cham\s+dut|cham\s+dut\s+hop\s+dong|don\s+di|tra\s+nha|lay\s+lai\s+nha|bao\s+truoc)/.test(
        folded
      );
    if (!hasNoticeContext) {
      return {
        isViolation: false,
        riskLevel: 'GREEN_SAFE',
        statutoryCitation: citation,
        reason: 'Điều khoản phù hợp quy định thời hạn báo trước thuê nhà.',
      };
    }

    // Neo chặt vào động từ báo trước / dọn đi / bàn giao / trả nhà để tránh bắt nhầm hạn chậm trả tiền thuê hoặc hoàn cọc
    const noticeRegex =
      /(?:bao\s+truoc|(?:yeu\s+cau|buoc)[^.\n\d]{0,18}?don\s+di|don\s+di\s+(?:trong(?:\s+vong)?|sau)|ban\s+giao\s+nha\s+trong(?:\s+vong)?|tra\s+nha\s+trong(?:\s+vong)?)[^.\n\d]{0,18}?(\d+)\s*(ngay|thang)/gi;
    let match: RegExpExecArray | null;
    let minDays: number | null = null;

    while ((match = noticeRegex.exec(folded)) !== null) {
      const num = parseInt(match[1], 10);
      const unit = match[2].toLowerCase();
      const days = unit === 'thang' ? num * 30 : num;
      if (minDays === null || days < minDays) {
        minDays = days;
      }
    }

    if (minDays !== null && minDays < thresholdDays) {
      return {
        isViolation: true,
        riskLevel: 'YELLOW_WARNING',
        statutoryCitation: citation,
        reason: formatLimitMessage(
          rule?.reasonTemplate,
          `Thời hạn báo trước hoặc yêu cầu dọn đi (${minDays} ngày) ngắn hơn mức tối thiểu ${thresholdDays} ngày theo quy định tại ${citation}.`,
          { value: minDays.toString(), threshold: thresholdDays.toString(), citation }
        ),
        suggestedWording: formatLimitMessage(
          rule?.suggestedWordingTemplate,
          `Kính đề nghị sửa đổi: Bên đơn phương chấm dứt hợp đồng thuê nhà ở phải thông báo bằng văn bản cho bên kia biết trước ít nhất ${thresholdDays} ngày theo quy định tại ${citation}.`,
          { threshold: thresholdDays.toString(), citation }
        ),
      };
    }

    return {
      isViolation: false,
      riskLevel: 'GREEN_SAFE',
      statutoryCitation: citation,
      reason: 'Thời hạn báo trước chấm dứt hợp đồng thuê nhà hợp lệ.',
    };
  }

  /**
   * Kiểm tra trần lãi suất vay theo quy tắc cấu hình động
   */
  static checkCivilLoanInterest(text: string, rule?: StatutoryLimitRule): LimitCheckResult {
    const folded = removeVietnameseDiacritics(text.toLowerCase());
    const thresholdPercent = rule?.threshold ?? 20;
    const citation = rule?.statutoryCitation ?? 'Khoản 1 Điều 468 Bộ luật Dân sự 2015';

    // Neo vào từ khóa lãi suất / lãi vay / tiền lãi (hỗ trợ có dấu & không dấu)
    const interestRegex =
      /(?:lai\s+suat|muc\s+lai|tien\s+lai|lai\s+vay|lai)[^.\n%\d]{0,35}?(\d+(?:[\.,]\d+)?)\s*%\s*(?:\/|\s*tren\s*|\s*moi\s*)?\s*(nam|thang)?/gi;

    let match: RegExpExecArray | null;
    while ((match = interestRegex.exec(folded)) !== null) {
      const rawRate = parseFloat(match[1].replace(',', '.'));
      const unit = match[2]?.toLowerCase() || 'nam';
      const annualizedRate = unit === 'thang' ? rawRate * 12 : rawRate;

      if (annualizedRate > thresholdPercent) {
        return {
          isViolation: true,
          riskLevel: 'RED_ILLEGAL',
          statutoryCitation: citation,
          reason: formatLimitMessage(
            rule?.reasonTemplate,
            `Mức lãi suất thỏa thuận (${annualizedRate}%/năm) vượt quá trần quy định không được vượt quá ${thresholdPercent}%/năm của khoản tiền vay theo ${citation}.`,
            { value: annualizedRate.toString(), threshold: thresholdPercent.toString(), citation }
          ),
          suggestedWording: formatLimitMessage(
            rule?.suggestedWordingTemplate,
            `Đề nghị điều chỉnh mức lãi suất vay không vượt quá ${thresholdPercent}%/năm theo quy định tại ${citation}.`,
            { threshold: thresholdPercent.toString(), citation }
          ),
        };
      }
    }

    return {
      isViolation: false,
      riskLevel: 'GREEN_SAFE',
      statutoryCitation: citation,
      reason: 'Mức lãi suất nằm trong giới hạn trần luật định.',
    };
  }

  /**
   * Kiểm tra điều khoản chấm dứt hợp đồng và bồi thường theo quy tắc cấu hình động
   */
  static checkAdvanceNotice(text: string, rule?: StatutoryLimitRule): LimitCheckResult {
    const folded = removeVietnameseDiacritics(text.toLowerCase());
    const citation = rule?.statutoryCitation ?? 'Điều 35 và Điều 40 Bộ luật Lao động 2019';

    // Phân biệt: Nếu hợp đồng trích dẫn bồi thường khi không báo trước (HỢP PHÁP theo Khoản 2 Điều 40 BLLĐ)
    if (
      folded.includes('nhung ngay khong bao truoc') ||
      (folded.includes('khong bao truoc') && folded.includes('tuong ung voi tien luong'))
    ) {
      return {
        isViolation: false,
        riskLevel: 'GREEN_SAFE',
        statutoryCitation: 'Khoản 2 Điều 40 Bộ luật Lao động 2019',
        reason: 'Nghĩa vụ bồi thường khi không báo trước tuân thủ đúng quy định tại Khoản 2 Điều 40 Bộ luật Lao động 2019.',
      };
    }

    // Phát hiện phạt cố định trái luật: bồi thường X tháng tiền lương khi nghỉ việc
    const fixedPenaltyRegex = /(?:boi\s+thuong|phat)\s*(?:\d+|[a-zA-Z]+)?\s*thang\s+tien\s+luong/i;
    if (
      (folded.includes('nghi viec truoc') || folded.includes('cham dut truoc han') || folded.includes('tu y nghi viec')) &&
      (fixedPenaltyRegex.test(folded) || (folded.includes('boi thuong') && folded.includes('tien luong')))
    ) {
      return {
        isViolation: true,
        riskLevel: 'RED_ILLEGAL',
        statutoryCitation: citation,
        reason:
          rule?.reasonTemplate ??
          `Người lao động có quyền đơn phương chấm dứt hợp đồng lao động chỉ cần báo trước theo thời hạn luật định (Điều 35 BLLĐ 2019). Việc áp đặt mức phạt tiền lương cố định khi người lao động nghỉ việc là trái pháp luật trừ khi vi phạm nghĩa vụ báo trước.`,
        suggestedWording:
          rule?.suggestedWordingTemplate ??
          `Kính đề nghị sửa đổi: Người lao động có quyền đơn phương chấm dứt hợp đồng lao động khi báo trước 30 ngày theo quy định tại Điều 35 Bộ luật Lao động 2019 mà không phải bồi thường tiền lương.`,
      };
    }

    return {
      isViolation: false,
      riskLevel: 'GREEN_SAFE',
      statutoryCitation: citation,
      reason: 'Điều khoản chấm dứt phù hợp quy định.',
    };
  }
}
