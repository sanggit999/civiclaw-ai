'use client';

import React, { useState } from 'react';
import {
  VStack,
  HStack,
  Heading,
  Text,
  Card,
  Button,
  Badge,
  Banner,
  Divider,
  StatusDot,
  StackItem,
} from '@astryxdesign/core';
import { StatCard } from '@/components/StatCard';
import { PageContainer } from '@/components/PageContainer';
import {
  auditContractDirect,
  fetchContractVersions,
  compareContractVersions,
  ContractAuditReport,
  ContractVersionSummary,
  ContractVersionComparisonResult,
} from '@/lib/api-client';

const SAMPLE_CONTRACTS = {
  rental: {
    name: 'Thuê Nhà (Bẫy cọc 3 ngày)',
    type: 'RENTAL',
    badge: 'RỦI RO CAO',
    badgeVariant: 'warning' as const,
    text: `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc

HỢP ĐỒNG THUÊ PHÒNG TRỌ VÀ NHÀ Ở

Bên A (Bên cho thuê): Nguyễn Văn A, CMND: 0123456789.
Bên B (Bên thuê): Trần Thị B, CMND: 0987654321.

Hai bên thỏa thuận ký hợp đồng với các điều khoản sau:
Điều 1: Bên A đồng ý cho Bên B thuê phòng tại số 123 đường Cầu Giấy, Hà Nội.
Điều 2: Thời hạn thuê là 12 tháng kể từ ngày ký. Giá thuê là 5.000.000 đồng/tháng.
Điều 3: Bên B phải đặt cọc số tiền 10.000.000 đồng (tương đương 02 tháng tiền nhà).
Điều 4: Tiền cọc sẽ bị Bên A tịch thu toàn bộ 100% nếu Bên B nộp tiền thuê nhà chậm quá 03 ngày kể từ ngày đầu tháng mà không cần thông báo trước.
Điều 5: Bên A có toàn quyền đơn phương chấm dứt hợp đồng và yêu cầu Bên B dọn đi trong vòng 03 ngày nếu Bên A có nhu cầu sử dụng lại nhà cho người thân.
Điều 6: Hợp đồng có hiệu lực kể từ ngày ký.`,
  },
  labor: {
    name: 'Lao Động (Thử việc 90 ngày & Lương 70%)',
    type: 'LABOR',
    badge: 'RỦI RO TRUNG BÌNH',
    badgeVariant: 'blue' as const,
    text: `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc

HỢP ĐỒNG LAO ĐỘNG THỬ VIỆC

Người sử dụng lao động: Công ty TNHH Giải Pháp Công Nghệ X.
Người lao động: Lê Văn C, chức danh: Chuyên viên kinh doanh giải pháp.

Hai bên thỏa thuận:
Điều 1: Loại hợp đồng: Thử việc vị trí Chuyên viên kinh doanh.
Điều 2: Thời gian thử việc là 90 ngày (03 tháng) liên tục kể từ ngày nhận việc.
Điều 3: Mức lương trong thời gian thử việc bằng 70% mức lương chính thức.
Điều 4: Trong thời gian thử việc, nếu người lao động nghỉ việc vì bất kỳ lý do gì thì không được thanh toán lương của tháng đó.
Điều 5: Công ty không có trách nhiệm đóng các loại bảo hiểm xã hội bắt buộc trong thời gian thử việc.`,
  },
  loan: {
    name: 'Vay Tiền (Lãi suất 30%/năm)',
    type: 'CIVIL',
    badge: 'LÃI VƯỢT TRẦN',
    badgeVariant: 'warning' as const,
    text: `GIẤY VAY TIỀN VÀ HỢP ĐỒNG VAY TÀI SẢN

Bên cho vay: Hoàng Văn D.
Bên vay: Vũ Thị E.

Nội dung thỏa thuận:
Điều 1: Bên D cho Bên E vay số tiền: 100.000.000 VNĐ (Một trăm triệu đồng).
Điều 2: Thời hạn vay là 06 tháng kể từ ngày 01/01/2026 đến ngày 01/07/2026.
Điều 3: Lãi suất vay là 2,5%/tháng (tương đương 30%/năm) tính trên dư nợ gốc ban đầu, thanh toán vào ngày 05 hàng tháng.
Điều 4: Nếu Bên E chậm trả nợ gốc quá 05 ngày, Bên D có quyền tịch thu tài sản thế chấp là xe máy SH mà không cần qua thủ tục đấu giá hay cơ quan tòa án.`,
  },
};

const CATEGORY_OPTIONS = [
  { value: 'AUTO', label: 'Tự động nhận diện (AUTO)' },
  { value: 'RENTAL', label: 'Thuê nhà (RENTAL)' },
  { value: 'LABOR', label: 'Lao động (LABOR)' },
  { value: 'CIVIL', label: 'Vay / Dân sự (CIVIL)' },
] as const;

export default function ContractPlaygroundPage() {
  const [contractText, setContractText] = useState(SAMPLE_CONTRACTS.rental.text);
  const [contractType, setContractType] = useState<string>('AUTO');
  const [activeSample, setActiveSample] = useState<'rental' | 'labor' | 'loan'>('rental');
  const [documentId, setDocumentId] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<ContractAuditReport | null>(null);
  const [versions, setVersions] = useState<ContractVersionSummary[]>([]);
  const [compareV1, setCompareV1] = useState<number>(1);
  const [compareV2, setCompareV2] = useState<number>(2);
  const [diffResult, setDiffResult] = useState<ContractVersionComparisonResult | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const syncCompareSelection = (list: ContractVersionSummary[]) => {
    if (list.length >= 2) {
      const sorted = [...list].sort((a, b) => a.versionNumber - b.versionNumber);
      setCompareV1(sorted[sorted.length - 2].versionNumber);
      setCompareV2(sorted[sorted.length - 1].versionNumber);
    }
  };

  const handleSelectSample = (sampleKey: 'rental' | 'labor' | 'loan') => {
    const sample = SAMPLE_CONTRACTS[sampleKey];
    setActiveSample(sampleKey);
    setContractText(sample.text);
    setContractType(sample.type);
    setDocumentId(undefined);
    setVersions([]);
    setDiffResult(null);
    setReport(null);
  };

  const handleRunAudit = async (asNewVersion: boolean = false) => {
    if (!contractText.trim()) return;
    setLoading(true);
    setDiffResult(null);
    try {
      const targetDocId = asNewVersion ? documentId : undefined;
      const res = await auditContractDirect(contractText, contractType, {
        documentId: targetDocId,
      });
      setReport(res);
      if (res.documentId) {
        setDocumentId(res.documentId);
        setLoadingVersions(true);
        const versionList = await fetchContractVersions(res.documentId);
        setVersions(versionList);
        syncCompareSelection(versionList);
        setLoadingVersions(false);
      }
    } finally {
      setLoading(false);
      setLoadingVersions(false);
    }
  };

  const handleRefreshVersions = async () => {
    if (!documentId) return;
    setLoadingVersions(true);
    try {
      const versionList = await fetchContractVersions(documentId);
      setVersions(versionList);
      syncCompareSelection(versionList);
    } finally {
      setLoadingVersions(false);
    }
  };

  const handleCompareVersions = async () => {
    if (!documentId || versions.length < 2) return;
    setLoadingDiff(true);
    try {
      const res = await compareContractVersions(documentId, compareV1, compareV2);
      setDiffResult(res);
    } finally {
      setLoadingDiff(false);
    }
  };

  const actionableFindings =
    report?.findings.filter((f) => f.riskLevel === 'RED' || f.riskLevel === 'YELLOW') || [];

  return (
    <PageContainer
      title="Sân Thử Nghiệm Kiểm Toán Hợp Đồng (Contract Auditor Testbed)"
      description="Thử nghiệm trực tiếp Agentic Contract Auditor đối soát các điều khoản hợp đồng cá nhân với 7 văn bản luật chính thống và phát hiện bẫy pháp lý."
    >
      {/* Thanh lựa chọn Preset mẫu nhanh */}
      <Card
        padding={3}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Text
            type="supporting"
            style={{
              fontSize: '12px',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: '#94A3B8',
            }}
          >
            Mẫu Thử Nghiệm Nhanh:
          </Text>
          {(['rental', 'labor', 'loan'] as const).map((key) => {
            const s = SAMPLE_CONTRACTS[key];
            const isSelected = activeSample === key;
            return (
              <Button
                key={key}
                label={`${s.name} [${s.badge}]`}
                variant={isSelected ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => handleSelectSample(key)}
              />
            );
          })}
        </HStack>
      </Card>

      {/* Editor nhập văn bản hợp đồng */}
      <Card
        padding={4}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <VStack gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
              Văn Bản Hợp Đồng Cần Rà Soát
            </Heading>
            <Badge label={`Chế độ: ${contractType}`} variant="teal" />
            {documentId && (
              <Badge
                label={`Hồ sơ: ${documentId.slice(0, 8)} • v${report?.versionNumber || versions.length || 1}`}
                variant="blue"
              />
            )}
          </HStack>

          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" style={{ fontSize: '12px', color: '#94A3B8' }}>
              Loại hợp đồng:
            </Text>
            {CATEGORY_OPTIONS.map((opt) => (
              <Button
                key={opt.value}
                label={opt.label}
                variant={contractType === opt.value ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setContractType(opt.value)}
              />
            ))}
          </HStack>

          <textarea
            value={contractText}
            onChange={(e) => setContractText(e.target.value)}
            rows={11}
            style={{
              width: '100%',
              padding: '16px',
              borderRadius: '8px',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              fontFamily: 'var(--font-family-code)',
              fontSize: '13px',
              lineHeight: '1.6',
              boxSizing: 'border-box',
              resize: 'vertical',
              backgroundColor: '#090D16',
              color: '#F8FAFC',
              outline: 'none',
              transition: 'border-color 0.15s ease',
            }}
            placeholder="Dán toàn văn nội dung hợp đồng cá nhân (có dấu hoặc không dấu) vào đây..."
          />

          <HStack gap={3} vAlign="center" wrap="wrap">
            <Button
              label={loading ? 'Đang phân tích điều khoản...' : 'Chạy Kiểm Toán Pháp Lý (Agentic RAG)'}
              variant="primary"
              size="md"
              onClick={() => handleRunAudit(false)}
            />
            {documentId && (
              <Button
                label={loading ? 'Đang lưu phiên bản...' : 'Kiểm Toán Thành Phiên Bản Mới'}
                variant="secondary"
                size="md"
                onClick={() => handleRunAudit(true)}
              />
            )}
            <Text
              type="supporting"
              style={{
                fontSize: '12px',
                color: '#64748B',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {contractText.length} ký tự • Kết nối Central API Gateway /contracts/audit
            </Text>
          </HStack>
        </VStack>
      </Card>

      {report?.errorMessage && (
        <Banner
          status="warning"
          title="Không Thể Hoàn Tất Kiểm Toán Hợp Đồng"
          description={report.errorMessage}
          isDismissable
          onDismiss={() => setReport(null)}
        />
      )}

      {/* Kết quả kiểm toán pháp lý */}
      {report && !report.errorMessage && (
        <VStack gap={4}>
          {/* Thẻ chỉ số rủi ro */}
          <HStack gap={3} wrap="wrap">
            <StackItem size="fill">
              <StatCard
                icon="⚖️"
                title="Mức Độ Rủi Ro Tổng Thể"
                value={
                  report.overallRisk === 'RED'
                    ? 'RỦI RO CAO'
                    : report.overallRisk === 'YELLOW'
                    ? 'CẦN ĐIỀU CHỈNH'
                    : 'AN TOÀN'
                }
                unit={`(${report.riskScore}/100)`}
                subtitle="Chỉ số rủi ro tổng hợp dựa trên 7 văn bản luật"
                badgeLabel={report.overallRisk}
                badgeVariant={
                  report.overallRisk === 'RED'
                    ? 'warning'
                    : report.overallRisk === 'YELLOW'
                    ? 'blue'
                    : 'success'
                }
                progress={report.riskScore}
                progressVariant={report.overallRisk === 'RED' ? 'warning' : 'success'}
                trendLabel={report.overallRisk === 'RED' ? 'Cảnh báo đỏ' : 'Khả dụng'}
                trendPositive={report.overallRisk === 'GREEN'}
              />
            </StackItem>

            <StackItem size="fill">
              <StatCard
                icon="🚨"
                title="Điều Khoản Bất Thường"
                value={actionableFindings.length}
                unit={`/ ${report.findings.length} điều khoản`}
                subtitle="Cần yêu cầu bên đối tác sửa đổi"
                badgeLabel="BẪY PHÁP LÝ"
                badgeVariant="teal"
                trendLabel={actionableFindings.length > 0 ? 'Cần đàm phán' : 'Đạt chuẩn'}
                trendPositive={actionableFindings.length === 0}
                progress={Math.min(100, actionableFindings.length * 25)}
                progressVariant="warning"
              />
            </StackItem>

            <StackItem size="fill">
              <StatCard
                icon="📚"
                title="Căn Cứ Pháp Luật Đối Soát"
                value="7"
                unit="bộ luật"
                subtitle="Dân sự, Lao động, Đất đai, Nhà ở, BHXH, Giao thông"
                badgeLabel={report.versionNumber ? `PHIÊN BẢN v${report.versionNumber}` : 'ĐÃ ĐỐI SOÁT'}
                badgeVariant="success"
                progress={100}
                progressVariant="success"
                trendLabel="100% Căn cứ"
                trendPositive={true}
              />
            </StackItem>
          </HStack>

          {/* Đánh giá chung */}
          <Card
            padding={4}
            style={{
              backgroundColor: '#131B2E',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
            }}
          >
            <VStack gap={2}>
              <HStack gap={2} vAlign="center">
                <StatusDot variant={report.overallRisk === 'RED' ? 'warning' : 'success'} label="Tóm tắt" />
                <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                  Tóm Tắt Nhận Định Pháp Lý Từ CivicLaw Auditor
                </Heading>
              </HStack>
              <Text type="body" style={{ lineHeight: '1.7', fontSize: '13.5px', color: '#CBD5E1' }}>
                {report.summary}
              </Text>
              {report.comparisonSummary && (
                <Text type="supporting" style={{ fontSize: '12.5px', color: '#38BDF8' }}>
                  So sánh phiên bản: {report.comparisonSummary}
                </Text>
              )}
            </VStack>
          </Card>

          {/* Chi tiết từng điều khoản */}
          <Card
            padding={4}
            style={{
              backgroundColor: '#131B2E',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
            }}
          >
            <VStack gap={4}>
              <HStack gap={2} vAlign="center">
                <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                  Chi Tiết Các Điều Khoản Rà Soát
                </Heading>
                <Badge label={`${report.findings.length} điều khoản`} variant="warning" />
              </HStack>

              <VStack gap={3}>
                {report.findings.map((finding, idx) => {
                  const isRed = finding.riskLevel === 'RED';
                  const isYellow = finding.riskLevel === 'YELLOW';
                  return (
                    <Card
                      key={idx}
                      padding={3}
                      style={{
                        borderLeft: isRed
                          ? '4px solid #EF4444'
                          : isYellow
                          ? '4px solid #F59E0B'
                          : '4px solid #10B981',
                        backgroundColor: isRed
                          ? 'rgba(239, 68, 68, 0.08)'
                          : isYellow
                          ? 'rgba(245, 158, 11, 0.08)'
                          : 'rgba(16, 185, 129, 0.06)',
                        border: isRed
                          ? '1px solid rgba(239, 68, 68, 0.25)'
                          : isYellow
                          ? '1px solid rgba(245, 158, 11, 0.25)'
                          : '1px solid rgba(16, 185, 129, 0.2)',
                        borderRadius: '8px',
                      }}
                    >
                      <VStack gap={2}>
                        <HStack gap={2} vAlign="center">
                          <Heading level={4} style={{ fontSize: '14.5px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                            {finding.clauseTitle || `Điều khoản ${idx + 1}`}
                          </Heading>
                          <Badge
                            label={
                              isRed ? 'Vi Phạm Nghiêm Trọng' : isYellow ? 'Rủi Ro Trung Bình' : 'Hợp Lệ An Toàn'
                            }
                            variant={isRed ? 'warning' : isYellow ? 'blue' : 'success'}
                          />
                        </HStack>

                        <VStack gap={1}>
                          <Text
                            type="supporting"
                            style={{
                              fontSize: '11px',
                              fontWeight: 600,
                              textTransform: 'uppercase',
                              letterSpacing: '0.05em',
                              color: isRed ? '#FCA5A5' : isYellow ? '#FCD34D' : '#6EE7B7',
                            }}
                          >
                            NHẬN ĐỊNH PHÁP LÝ:
                          </Text>
                          <Text type="body" style={{ fontWeight: 500, fontSize: '13.5px', color: '#F8FAFC' }}>
                            {finding.issue}
                          </Text>
                        </VStack>

                        {finding.recommendation && (
                          <VStack gap={1}>
                            <Text
                              type="supporting"
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em',
                                color: '#94A3B8',
                              }}
                            >
                              KHUYẾN NGHỊ ĐIỀU CHỈNH:
                            </Text>
                            <Text type="body" style={{ fontSize: '13.5px', color: '#CBD5E1', lineHeight: 1.5 }}>
                              {finding.recommendation}
                            </Text>
                          </VStack>
                        )}

                        {finding.legalBasis && (
                          <HStack
                            gap={2}
                            vAlign="center"
                            wrap="wrap"
                            style={{
                              marginTop: '4px',
                              borderTop: '1px dashed rgba(255, 255, 255, 0.1)',
                              paddingTop: '8px',
                            }}
                          >
                            <Text
                              type="supporting"
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em',
                                color: '#94A3B8',
                              }}
                            >
                              CĂN CỨ ĐỐI CHIẾU:
                            </Text>
                            <Badge label={finding.legalBasis} variant="teal" />
                          </HStack>
                        )}
                      </VStack>
                    </Card>
                  );
                })}
              </VStack>
            </VStack>
          </Card>

          {/* Điều khoản bắt buộc còn thiếu */}
          {report.missingClauses && report.missingClauses.length > 0 && (
            <Card
              padding={4}
              style={{
                backgroundColor: '#131B2E',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '10px',
              }}
            >
              <VStack gap={3}>
                <HStack gap={2} vAlign="center">
                  <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                    Điều Khoản Bắt Buộc Còn Thiếu
                  </Heading>
                  <Badge label={`${report.missingClauses.length} mục`} variant="blue" />
                </HStack>
                <VStack gap={2}>
                  {report.missingClauses.map((mc, i) => (
                    <HStack key={i} gap={2} vAlign="center" wrap="wrap">
                      <Badge label={mc.statutoryReference} variant="teal" />
                      <Text type="body" style={{ fontSize: '13px', color: '#CBD5E1' }}>
                        {mc.description}
                      </Text>
                    </HStack>
                  ))}
                </VStack>
              </VStack>
            </Card>
          )}

          {/* Lịch sử phiên bản hợp đồng (/contracts/versions) */}
          {documentId && (
            <Card
              padding={4}
              style={{
                backgroundColor: '#131B2E',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '10px',
              }}
            >
              <VStack gap={3}>
                <HStack gap={2} vAlign="center">
                  <StackItem size="fill">
                    <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                      Lịch Sử Phiên Bản Kiểm Toán (`/contracts/versions`)
                    </Heading>
                  </StackItem>
                  <Button
                    label={loadingVersions ? 'Đang tải...' : 'Tải Lịch Sử Phiên Bản'}
                    variant="secondary"
                    size="sm"
                    onClick={handleRefreshVersions}
                  />
                </HStack>
                <Divider style={{ borderColor: 'rgba(255, 255, 255, 0.08)' }} />
                {versions.length === 0 ? (
                  <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
                    Chưa có danh sách phiên bản chi tiết.
                  </Text>
                ) : (
                  <VStack gap={2}>
                    {versions.map((ver) => (
                      <HStack key={ver.versionNumber} gap={3} vAlign="center" wrap="wrap">
                        <Badge label={`Phiên bản v${ver.versionNumber}`} variant="teal" />
                        <Text type="body" style={{ fontSize: '13px', color: '#F8FAFC' }}>
                          {ver.fileName}
                        </Text>
                        {typeof ver.safetyScore === 'number' && (
                          <Badge label={`An toàn: ${ver.safetyScore}/100`} variant="blue" />
                        )}
                        <Text type="supporting" style={{ fontSize: '12px', color: '#64748B' }}>
                          {new Date(ver.createdAt).toLocaleString('vi-VN')}
                        </Text>
                      </HStack>
                    ))}

                    {versions.length >= 2 && (
                      <>
                        <Divider style={{ borderColor: 'rgba(255, 255, 255, 0.08)', marginTop: '8px' }} />
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text type="supporting" style={{ fontSize: '12.5px', color: '#94A3B8' }}>
                            So sánh Version:
                          </Text>
                          <select
                            aria-label="Phiên bản gốc"
                            value={compareV1}
                            onChange={(e) => setCompareV1(Number(e.target.value))}
                            style={{
                              backgroundColor: '#090D16',
                              color: '#F8FAFC',
                              border: '1px solid rgba(255,255,255,0.16)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '12.5px',
                            }}
                          >
                            {versions.map((v) => (
                              <option key={`v1-${v.versionNumber}`} value={v.versionNumber}>
                                v{v.versionNumber} ({v.safetyScore ?? '-'}đ)
                              </option>
                            ))}
                          </select>
                          <Text type="supporting" style={{ fontSize: '12.5px', color: '#64748B' }}>
                            →
                          </Text>
                          <select
                            aria-label="Phiên bản mới"
                            value={compareV2}
                            onChange={(e) => setCompareV2(Number(e.target.value))}
                            style={{
                              backgroundColor: '#090D16',
                              color: '#F8FAFC',
                              border: '1px solid rgba(255,255,255,0.16)',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              fontSize: '12.5px',
                            }}
                          >
                            {versions.map((v) => (
                              <option key={`v2-${v.versionNumber}`} value={v.versionNumber}>
                                v{v.versionNumber} ({v.safetyScore ?? '-'}đ)
                              </option>
                            ))}
                          </select>
                          <Button
                            label={loadingDiff ? 'Đang đối chiếu...' : 'So Sánh Phiên Bản (Diff)'}
                            variant="primary"
                            size="sm"
                            onClick={handleCompareVersions}
                          />
                        </HStack>

                        {diffResult && (
                          <Card
                            padding={3}
                            style={{
                              backgroundColor: '#090D16',
                              border: '1px solid rgba(56, 189, 248, 0.25)',
                              borderRadius: '8px',
                              marginTop: '6px',
                            }}
                          >
                            {diffResult.errorMessage ? (
                              <Text type="body" style={{ fontSize: '13px', color: '#F59E0B' }}>
                                {diffResult.errorMessage}
                              </Text>
                            ) : (
                              <VStack gap={2}>
                                <HStack gap={2} vAlign="center" wrap="wrap">
                                  <Badge
                                    label={
                                      diffResult.status === 'IMPROVED'
                                        ? 'CẢI THIỆN'
                                        : diffResult.status === 'REGRESSED'
                                          ? 'THỤT LÙI'
                                          : 'KHÔNG ĐỔI'
                                    }
                                    variant={
                                      diffResult.status === 'IMPROVED'
                                        ? 'success'
                                        : diffResult.status === 'REGRESSED'
                                          ? 'warning'
                                          : 'blue'
                                    }
                                  />
                                  <Badge
                                    label={`Biến thiên: ${diffResult.scoreDelta >= 0 ? '+' : ''}${diffResult.scoreDelta} điểm`}
                                    variant="teal"
                                  />
                                  <Text type="supporting" style={{ fontSize: '12px', color: '#94A3B8' }}>
                                    v{diffResult.previousVersion} → v{diffResult.currentVersion}
                                  </Text>
                                </HStack>
                                <Text type="body" style={{ fontSize: '13px', color: '#E2E8F0', lineHeight: 1.5 }}>
                                  {diffResult.summary}
                                </Text>
                                <HStack gap={4} wrap="wrap">
                                  <VStack gap={1}>
                                    <Text type="supporting" style={{ fontSize: '11.5px', fontWeight: 600, color: '#10B981' }}>
                                      ĐÃ KHẮC PHỤC ({diffResult.resolvedViolations.length})
                                    </Text>
                                    {diffResult.resolvedViolations.length === 0 ? (
                                      <Text type="supporting" style={{ fontSize: '12px', color: '#64748B' }}>
                                        Không có
                                      </Text>
                                    ) : (
                                      diffResult.resolvedViolations.map((rv, idx) => (
                                        <Text key={idx} type="body" style={{ fontSize: '12.5px', color: '#A7F3D0' }}>
                                          • {rv.clauseTitle}
                                        </Text>
                                      ))
                                    )}
                                  </VStack>
                                  <VStack gap={1}>
                                    <Text type="supporting" style={{ fontSize: '11.5px', fontWeight: 600, color: '#F59E0B' }}>
                                      MỚI PHÁT SINH ({diffResult.newViolations.length})
                                    </Text>
                                    {diffResult.newViolations.length === 0 ? (
                                      <Text type="supporting" style={{ fontSize: '12px', color: '#64748B' }}>
                                        Không có
                                      </Text>
                                    ) : (
                                      diffResult.newViolations.map((nv, idx) => (
                                        <Text key={idx} type="body" style={{ fontSize: '12.5px', color: '#FDE68A' }}>
                                          • {nv.clauseTitle} ({nv.riskLevel})
                                        </Text>
                                      ))
                                    )}
                                  </VStack>
                                </HStack>
                              </VStack>
                            )}
                          </Card>
                        )}
                      </>
                    )}
                  </VStack>
                )}
              </VStack>
            </Card>
          )}
        </VStack>
      )}
    </PageContainer>
  );
}
