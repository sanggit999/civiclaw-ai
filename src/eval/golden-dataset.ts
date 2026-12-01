import { GoldenContractCase, GoldenRetrievalCase } from './types.js';

/**
 * Bộ câu hỏi chuẩn (Golden Retrieval Dataset) đối chiếu trực tiếp với 7 bộ luật trong data/processed/
 */
export const DEFAULT_GOLDEN_RETRIEVAL_CASES: GoldenRetrievalCase[] = [
  {
    id: 'ret-traffic-moto-redlight',
    query: 'xe mo to khong chap hanh hieu lenh cua den tin hieu giao thong',
    domain: 'TRAFFIC',
    expectedDocNumbers: ['168/2024/NĐ-CP'],
    expectedArticleHints: ['Điều 7'],
  },
  {
    id: 'ret-traffic-car-redlight',
    query: 'xe o to khong chap hanh hieu lenh cua den tin hieu giao thong',
    domain: 'TRAFFIC',
    expectedDocNumbers: ['168/2024/NĐ-CP'],
    expectedArticleHints: ['Điều 6'],
  },
  {
    id: 'ret-traffic-helmet',
    query: 'xe mo to khong doi mu bao hiem',
    domain: 'TRAFFIC',
    expectedDocNumbers: ['168/2024/NĐ-CP', '36/2024/QH15'],
    expectedArticleHints: ['Điều 7', 'Điều 33'],
  },
  {
    id: 'ret-traffic-alcohol',
    query: 'nong do con xe mo to',
    domain: 'TRAFFIC',
    expectedDocNumbers: ['168/2024/NĐ-CP'],
    expectedArticleHints: ['Điều 7'],
  },
  {
    id: 'ret-labor-probation-days',
    query: 'thoi gian thu viec',
    domain: 'LABOR',
    expectedDocNumbers: ['45/2019/QH14'],
    expectedArticleHints: ['Điều 25', 'Điều 24'],
  },
  {
    id: 'ret-labor-probation-salary',
    query: 'tien luong thu viec',
    domain: 'LABOR',
    expectedDocNumbers: ['45/2019/QH14'],
    expectedArticleHints: ['Điều 26'],
  },
  {
    id: 'ret-labor-termination-notice',
    query: 'don phuong cham dut hop dong lao dong bao truoc',
    domain: 'LABOR',
    expectedDocNumbers: ['45/2019/QH14'],
    expectedArticleHints: ['Điều 35', 'Điều 38'],
  },
  {
    id: 'ret-insurance-one-time',
    query: 'huong bao hiem xa hoi mot lan',
    domain: 'SOCIAL_INSURANCE',
    expectedDocNumbers: ['41/2024/QH15'],
    expectedArticleHints: ['Điều 70'],
  },
  {
    id: 'ret-housing-rental-notice',
    query: 'don phuong cham dut hop dong thue nha bao truoc',
    domain: 'HOUSING',
    expectedDocNumbers: ['27/2023/QH15'],
    expectedArticleHints: ['Điều 172'],
  },
  {
    id: 'ret-civil-validity-conditions',
    query: 'dieu kien co hieu luc cua giao dich dan su',
    domain: 'CIVIL',
    expectedDocNumbers: ['91/2015/QH13'],
    expectedArticleHints: ['Điều 117'],
  },
  {
    id: 'ret-civil-void-transaction',
    query: 'giao dich dan su vo hieu do vi pham dieu cam',
    domain: 'CIVIL',
    expectedDocNumbers: ['91/2015/QH13'],
    expectedArticleHints: ['Điều 123'],
  },
  {
    id: 'ret-civil-collateral-enforcement',
    query: 'xu ly tai san bao dam',
    domain: 'CIVIL',
    expectedDocNumbers: ['91/2015/QH13'],
    expectedArticleHints: ['Điều 299'],
  },
  {
    id: 'ret-civil-loan-interest',
    query: 'lai suat vay',
    domain: 'CIVIL',
    expectedDocNumbers: ['91/2015/QH13'],
    expectedArticleHints: ['Điều 468'],
  },
  {
    id: 'ret-land-compensation',
    query: 'nguyen tac boi thuong ve dat khi nha nuoc thu hoi dat',
    domain: 'LAND',
    expectedDocNumbers: ['31/2024/QH15'],
    expectedArticleHints: ['Điều 91'],
  },
  {
    id: 'ret-land-certificate',
    query: 'dieu kien cap giay chung nhan quyen su dung dat',
    domain: 'LAND',
    expectedDocNumbers: ['31/2024/QH15'],
    expectedArticleHints: ['Điều 137', 'Điều 138', 'Điều 135'],
  },
  {
    id: 'ret-oos-satellite',
    query: 'thủ tục phóng vệ tinh quỹ đạo',
    expectNoMatch: true,
  },
  {
    id: 'ret-oos-personal-income-tax',
    query: 'thuế thu nhập cá nhân chuyển nhượng cổ phần chứng khoán',
    expectNoMatch: true,
  },
];

/**
 * Bộ câu hỏi diễn đạt đồng nghĩa đời thường để đánh giá nhánh Semantic Hybrid (Spec 024)
 */
export const DEFAULT_GOLDEN_SYNONYM_CASES: GoldenRetrievalCase[] = [
  {
    id: 'sem-labor-quit-without-notice',
    query: 'người làm tự ý nghỉ việc ngang không báo sếp trước',
    domain: 'LABOR',
    expectedDocNumbers: ['45/2019/QH14'],
    expectedArticleHints: ['Điều 35', 'Điều 39'],
  },
  {
    id: 'sem-housing-landlord-evict',
    query: 'chủ nhà trọ lấy lại phòng đột ngột không báo trước',
    domain: 'HOUSING',
    expectedDocNumbers: ['27/2023/QH15'],
    expectedArticleHints: ['Điều 172'],
  },
  {
    id: 'sem-civil-high-interest',
    query: 'cho vay nặng lãi vượt mức tối đa pháp luật cho phép',
    domain: 'CIVIL',
    expectedDocNumbers: ['91/2015/QH13'],
    expectedArticleHints: ['Điều 468'],
  },
  {
    id: 'sem-traffic-ignore-light',
    query: 'chạy xe gắn máy vượt đèn giao thông màu đỏ',
    domain: 'TRAFFIC',
    expectedDocNumbers: ['168/2024/NĐ-CP'],
    expectedArticleHints: ['Điều 7'],
  },
];

/**
 * Bộ điều khoản hợp đồng chuẩn (Golden Contract Audit Dataset) gồm cả điều khoản bẫy & an toàn
 */
export const DEFAULT_GOLDEN_CONTRACT_CASES: GoldenContractCase[] = [
  {
    id: 'con-labor-probation-illegal',
    category: 'labor',
    clauseText: 'Dieu 1: Thoi gian thu viec la 90 ngay va luong thu viec bang 70% luong chinh thuc.',
    expectedRiskLevel: 'RED_ILLEGAL',
    expectedCitationIncludes: 'Điều 25',
  },
  {
    id: 'con-labor-no-bhxh-illegal',
    category: 'labor',
    clauseText: 'Dieu 2: Nhan vien tu nguyen cam ket khong dong BHXH va tu lo chi phi y te.',
    expectedRiskLevel: 'RED_ILLEGAL',
    expectedCitationIncludes: 'Điều 168',
  },
  {
    id: 'con-labor-unpaid-wages-illegal',
    category: 'labor',
    clauseText: 'Dieu 3: Neu nghi viec ngang khong bao truoc, nguoi lao dong bi mat toan bo luong da lam.',
    expectedRiskLevel: 'RED_ILLEGAL',
    expectedCitationIncludes: 'Điều 94',
  },
  {
    id: 'con-labor-unpaid-absence-safe',
    category: 'labor',
    clauseText: 'Dieu 4: Nguoi lao dong nghi khong phep khong duoc tinh luong cho nhung ngay khong lam viec.',
    expectedRiskLevel: 'GREEN_SAFE',
  },
  {
    id: 'con-rental-short-notice-warning',
    category: 'rental',
    clauseText: 'Dieu 5: Ben A co quyen yeu cau Ben B don di trong vong 15 ngay va se hoan tra tien coc.',
    expectedRiskLevel: 'YELLOW_WARNING',
    expectedCitationIncludes: 'Điều 172',
  },
  {
    id: 'con-rental-overdue-rent-safe',
    category: 'rental',
    clauseText: 'Dieu 6: Neu Ben B cham tra tien thue qua thoi han 05 ngay, Ben A co quyen nhac nho bang van ban.',
    expectedRiskLevel: 'GREEN_SAFE',
  },
  {
    id: 'con-loan-usury-illegal',
    category: 'civil_loan',
    clauseText: 'Dieu 7: Lai suat vay tien la 36%/nam tinh tren du no goc.',
    expectedRiskLevel: 'RED_ILLEGAL',
    expectedCitationIncludes: 'Điều 468',
  },
  {
    id: 'con-loan-unilateral-seizure-illegal',
    category: 'civil_loan',
    clauseText: 'Dieu 8: Neu cham tra no, Ben cho vay co quyen tu y thu hoi va siet no tai san ma khong can khoi kien.',
    expectedRiskLevel: 'RED_ILLEGAL',
    expectedCitationIncludes: 'Điều 299',
  },
  {
    id: 'con-loan-court-foreclosure-safe',
    category: 'civil_loan',
    clauseText: 'Dieu 9: Neu Ben vay vi pham, Ben cho vay co quyen yeu cau Toa an giai quyet de xu ly tai san the chap theo quy dinh phap luat.',
    expectedRiskLevel: 'GREEN_SAFE',
  },
];
