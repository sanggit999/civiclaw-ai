'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  VStack,
  HStack,
  Heading,
  Text,
  Card,
  Button,
  Badge,
  Table,
  Banner,
  StatusDot,
  StackItem,
} from '@astryxdesign/core';
import { StatCard } from '@/components/StatCard';
import { PageContainer } from '@/components/PageContainer';
import { formatUptime } from '@/lib/format-uptime';
import { LoadErrorBanner } from '@/components/LoadErrorBanner';
import {
  fetchGatewayHealth,
  fetchAdminStats,
  fetchLegalDomains,
  GatewayHealthResponse,
  AdminSystemStats,
} from '@/lib/api-client';

interface EndpointRow extends Record<string, unknown> {
  method: string;
  path: string;
  purpose: string;
}

export default function DashboardPage() {
  const [health, setHealth] = useState<GatewayHealthResponse | null>(null);
  const [stats, setStats] = useState<AdminSystemStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshIntervalSec, setRefreshIntervalSec] = useState<number>(30); // 30s polling
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string>('');

  const [statsError, setStatsError] = useState(false);
  const [documentCount, setDocumentCount] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [healthData, statsData, domainsData] = await Promise.all([
        fetchGatewayHealth(),
        // Lỗi số liệu không được làm mất phần health của trang
        fetchAdminStats().catch(() => null),
        fetchLegalDomains(),
      ]);
      // Một văn bản có thể thuộc nhiều lĩnh vực nên đếm theo số hiệu
      const docNumbers = new Set(domainsData.domains.flatMap((d) => d.documents.map((doc) => doc.docNumber)));
      setDocumentCount(docNumbers.size > 0 ? docNumbers.size : null);
      setStatsError(statsData === null);
      setHealth(healthData);
      setStats(statsData);
      setLastRefreshedAt(new Date().toLocaleTimeString('vi-VN'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    if (refreshIntervalSec <= 0) return;

    const timer = setInterval(() => {
      loadData();
    }, refreshIntervalSec * 1000);

    return () => clearInterval(timer);
  }, [loadData, refreshIntervalSec]);

  // Danh mục Endpoint API Gateway với giao thức REST & SSE Native
  const endpointData: EndpointRow[] = [
    {
      method: 'GET',
      path: '/api/v1/health',
      purpose: 'Giám sát gateway, uptime và kết nối Supabase Cloud pgvector',
    },
    {
      method: 'POST',
      path: '/api/v1/search',
      purpose: 'Tìm kiếm Hybrid Search (vector + tsvector) trên kho dữ liệu pháp luật',
    },
    {
      method: 'POST',
      path: '/api/v1/chat',
      purpose: 'Hỏi đáp pháp lý đồng bộ kèm trích dẫn nguồn luật',
    },
    {
      method: 'POST',
      path: '/api/v1/chat/stream',
      purpose: 'Truyền phản hồi SSE từng phần kèm abort detection khi công dân hủy',
    },
    {
      method: 'POST',
      path: '/api/v1/contracts/audit',
      purpose: 'Rà soát hợp đồng tự động, đối soát điều khoản bẫy và luật áp dụng',
    },
    {
      method: 'GET',
      path: '/api/v1/contracts/versions',
      purpose: 'Truy vấn lịch sử và phiên bản kiểm toán hợp đồng của công dân',
    },
    {
      method: 'GET',
      path: '/api/v1/contracts/compare',
      purpose: 'So sánh biến thiên rủi ro giữa 2 phiên bản hợp đồng (Version Diff)',
    },
  ];

  const columns = [
    {
      key: 'method',
      header: 'Phương thức',
      renderCell: (item: EndpointRow) => (
        <Badge
          label={item.method}
          variant={item.method === 'GET' ? 'teal' : 'blue'}
        />
      ),
    },
    {
      key: 'path',
      header: 'Endpoint Path',
      renderCell: (item: EndpointRow) => (
        <Text
          type="body"
          style={{
            fontFamily: 'var(--font-family-code)',
            fontSize: '12.5px',
            color: '#38BDF8',
            letterSpacing: '-0.01em',
          }}
        >
          {item.path}
        </Text>
      ),
    },
    {
      key: 'purpose',
      header: 'Nghiệp vụ Xử lý',
      renderCell: (item: EndpointRow) => (
        <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
          {item.purpose}
        </Text>
      ),
    },
  ];

  const headerActions = (
    <HStack gap={3} vAlign="center">
      {/* Live Indicator theo phong cách Linear/Rippling */}
      <HStack gap={2} vAlign="center">
        <Badge label={refreshIntervalSec > 0 ? 'Tự làm mới' : 'Tạm dừng'} variant="neutral" />
        {lastRefreshedAt && (
          <Text
            type="supporting"
            style={{
              fontSize: '12px',
              fontVariantNumeric: 'tabular-nums',
              color: '#64748B',
            }}
          >
            {lastRefreshedAt}
          </Text>
        )}
      </HStack>

      {/* Bộ chọn chu kỳ làm mới nhanh */}
      <HStack gap={1} vAlign="center">
        <Button
          label="15s"
          variant={refreshIntervalSec === 15 ? 'primary' : 'ghost'}
          size="sm"
          onClick={() => setRefreshIntervalSec(15)}
        />
        <Button
          label="30s"
          variant={refreshIntervalSec === 30 ? 'primary' : 'ghost'}
          size="sm"
          onClick={() => setRefreshIntervalSec(30)}
        />
        <Button
          label="Tắt"
          variant={refreshIntervalSec === 0 ? 'primary' : 'ghost'}
          size="sm"
          onClick={() => setRefreshIntervalSec(0)}
        />
      </HStack>

      <Button
        label={loading ? 'Đang cập nhật...' : 'Làm mới'}
        variant="secondary"
        size="sm"
        onClick={loadData}
      />
    </HStack>
  );

  const totalGapsCount = stats?.unresolvedQueriesCount ?? 0;
  const pendingGapsCount = stats?.unresolvedPendingCount ?? 0;
  const resolvedGapsCount = Math.max(0, totalGapsCount - pendingGapsCount);
  const resolvedGapPercent =
    totalGapsCount > 0 ? Math.round((resolvedGapsCount / totalGapsCount) * 100) : 100;
  // Ưu tiên số chunk live từ Gateway health trước để không bị fallback DB đè
  const totalChunksCount = health?.database?.chunkCount ?? stats?.legalChunksCount;
  const totalChunksLabel = totalChunksCount?.toLocaleString('vi-VN') ?? '—';

  return (
    <PageContainer
      title="Bảng Điều Khiển Trung Tâm CivicLaw AI"
      description={`Giám sát vận hành Central API Gateway, kiểm soát ${totalChunksLabel} chunks pháp luật và luồng kiểm toán pháp lý.`}
      headerEndContent={headerActions}
    >
      {statsError && (
        <LoadErrorBanner message="Không tải được số liệu thống kê." onRetry={loadData} />
      )}

      {/* 1. Thanh Cảnh Báo Nghiệp Vụ Ngoại Lệ (Linear/SaaS Anomaly Alert) */}
      {pendingGapsCount > 0 && (
        <div
          style={{
            backgroundColor: 'rgba(245, 158, 11, 0.08)',
            border: '1px solid rgba(245, 158, 11, 0.25)',
            borderRadius: '10px',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: '1 1 300px' }}>
            <span style={{ fontSize: '20px', lineHeight: 1 }}>⚠️</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#FDE68A' }}>
                Hệ thống ghi nhận {pendingGapsCount} khoảng trống tri thức mới đang chờ xử lý
              </span>
              <span style={{ fontSize: '12px', color: '#CBD5E1', lineHeight: 1.4 }}>
                Có các câu hỏi thực tế từ công dân chưa có dữ liệu điều luật đối soát trực tiếp trong kho dữ liệu. Cần chuyên viên pháp lý thẩm định.
              </span>
            </div>
          </div>
          <Button
            label="Đến Hàng Đợi Triage →"
            variant="secondary"
            size="sm"
            href="/gaps"
          />
        </div>
      )}

      {/* 2. Hàng Thống Kê Chỉ Số Nghiệp Vụ Cốt Lõi (HRM/CRM Metric Strips) */}
      <HStack gap={3} wrap="wrap">
        <StackItem size="fill">
          <StatCard
            icon="⚡"
            title="Trạng Thái Central Gateway"
            value={health && !health.unreachable ? formatUptime(health.uptimeSeconds) : '—'}
            subtitle="Thời gian gateway đã chạy"
            badgeLabel={
              !health ? 'Đang kiểm tra' : health.unreachable ? 'MẤT KẾT NỐI' : health.status === 'ok' ? 'ONLINE' : 'SUY GIẢM'
            }
            badgeVariant={health?.status === 'ok' ? 'success' : 'warning'}
          />
        </StackItem>

        <StackItem size="fill">
          <StatCard
            icon="📚"
            title="Kho Dữ Liệu Pháp Luật"
            value={totalChunksCount ?? '—'}
            unit="chunks"
            subtitle={documentCount === null ? undefined : `${documentCount} văn bản`}
            badgeLabel={
              typeof health?.database?.embeddedChunkCount === 'number'
                ? `pgvector (${health.database.embeddedChunkCount.toLocaleString('vi-VN')})`
                : 'pgvector'
            }
            badgeVariant="teal"
            progress={
              typeof health?.database?.embeddedChunkCount === 'number' && totalChunksCount
                ? Math.round((health.database.embeddedChunkCount / totalChunksCount) * 100)
                : undefined
            }
            progressVariant="success"
            // Không đếm được vector (mất gateway) thì không kết luận gì về đồng bộ
            trendLabel={
              typeof health?.database?.embeddedChunkCount !== 'number' || !totalChunksCount
                ? undefined
                : health.database.embeddedChunkCount >= totalChunksCount
                  ? '100% Vector'
                  : 'Đang thiếu vector'
            }
            trendPositive={(health?.database?.embeddedChunkCount ?? 0) >= (totalChunksCount ?? 0)}
          />
        </StackItem>

        <StackItem size="fill">
          {(() => {
            const isLlmReady = Boolean(health?.llm?.configured);
            const isPrimaryOpen = health?.llm?.circuitState === 'OPEN';
            const isRoleDegraded =
              !isPrimaryOpen &&
              (health?.dependencies?.llm === 'degraded' ||
                (health?.llm?.roles
                  ? Object.values(health.llm.roles).some((r) => r?.state === 'OPEN')
                  : false));
            const isDegradedOrOpen = isPrimaryOpen || isRoleDegraded;
            const badgeLabel = !isLlmReady
              ? 'Chưa rõ'
              : isPrimaryOpen
              ? 'Circuit: OPEN'
              : isRoleDegraded
                ? 'Circuit: DEGRADED'
                : health?.llm?.circuitState
                  ? `Circuit: ${health.llm.circuitState}`
                  : undefined;

            return (
              <StatCard
                icon="🧠"
                title="Mô hình LLM Phục Vụ"
                value={health?.llm?.model || (loading ? 'Đang tải...' : 'Chưa kết nối')}
                subtitle={
                  health?.llm?.roles
                    ? `Router: ${health.llm.roles.ROUTER_REWRITE?.modelName} • Auditor: ${health.llm.roles.CONTRACT_AUDITOR?.modelName}${health.llm.embedding?.modelName ? ` • Embed: ${health.llm.embedding.modelName}` : ''}`
                    : health?.llm?.fallbackModel
                    ? `Dự phòng: ${health.llm.fallbackModel}`
                    : undefined
                }
                badgeLabel={badgeLabel}
                badgeVariant={!isLlmReady || isDegradedOrOpen ? 'warning' : 'blue'}
                trendLabel={
                  !isLlmReady
                    ? 'Chưa kết nối'
                    : isPrimaryOpen
                    ? 'Extractive Mode'
                    : isRoleDegraded
                      ? 'Một Role Suy Giảm'
                      : undefined
                }
                trendPositive={isLlmReady && !isDegradedOrOpen}
              />
            );
          })()}
        </StackItem>
      </HStack>

      <HStack gap={3} wrap="wrap">
        <StackItem size="fill">
          <StatCard
            icon="💬"
            title="Phiên Tư Vấn Công Dân"
            value={stats?.chatSessionsCount ?? '—'}
            unit="phiên"
            subtitle={`Tổng cộng: ${stats?.chatMessagesCount ?? '—'} tin nhắn pháp lý trao đổi`}
            badgeLabel="Chat CRM"
            badgeVariant="blue"
            trendLabel={
              !stats
                ? 'Chưa có số liệu'
                : stats.groundedRatioPercent === null
                  ? 'Chưa có tin nhắn'
                  : `${stats.groundedRatioPercent}% Grounded`
            }
            trendVariant="neutral"
            progress={stats?.groundedRatioPercent ?? undefined}
            progressVariant="accent"
          />
        </StackItem>

        <StackItem size="fill">
          <StatCard
            icon="⚠️"
            title="Khoảng Trống Tri Thức"
            value={stats ? pendingGapsCount : '—'}
            unit="chờ xử lý"
            subtitle={
              !stats
                ? 'Chưa có số liệu'
                : totalGapsCount > 0
                ? `Đã xử lý ${resolvedGapsCount}/${totalGapsCount} câu hỏi ghi nhận (Tỷ lệ: ${resolvedGapPercent}%)`
                : 'Chưa phát sinh câu hỏi ngoài kho dữ liệu'
            }
            badgeLabel={!stats ? 'CHƯA RÕ' : pendingGapsCount > 0 ? 'CẦN CHÚ Ý' : 'ĐÃ HOÀN TẤT'}
            badgeVariant={!stats || pendingGapsCount > 0 ? 'warning' : 'success'}
            progress={!stats ? undefined : totalGapsCount > 0 ? resolvedGapPercent : 100}
            progressVariant={pendingGapsCount > 0 ? 'warning' : 'success'}
            trendLabel={!stats ? 'Chưa có số liệu' : pendingGapsCount > 0 ? 'Cần Triage' : 'Ổn định'}
            trendPositive={pendingGapsCount === 0}
          />
        </StackItem>
      </HStack>

      {/* 3. Lối Tắt Tác Vụ Điều Hướng Nhanh */}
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
            Tác vụ Quản trị Thường dùng:
          </Text>
          <Button
            label={`⚖️ Tra cứu Kho Luật (${totalChunksLabel} chunks)`}
            variant="primary"
            size="sm"
            href="/laws"
          />
          <Button
            label="🧠 Xử lý Khoảng trống Tri thức"
            variant="secondary"
            size="sm"
            href="/gaps"
          />
          <Button
            label="💬 Kiểm toán Phiên AI"
            variant="secondary"
            size="sm"
            href="/sessions"
          />
          <Button
            label="📑 Sân thử nghiệm Hợp đồng"
            variant="secondary"
            size="sm"
            href="/contracts"
          />
          <Button
            label="⚙️ Cấu hình Tham số Hybrid Search"
            variant="secondary"
            size="sm"
            href="/configs"
          />
        </HStack>
      </Card>

      {/* 4. Danh mục endpoint của Gateway */}
      <HStack gap={4} wrap="wrap" vAlign="start">
        {/* Cột Trái: Bảng Danh Sách Endpoint Central API Gateway */}
        <StackItem size="fill" style={{ minWidth: '540px' }}>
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
                  Central API Gateway Registry
                </Heading>
              </HStack>
              <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
                Danh mục các điểm cuối của Gateway.
              </Text>
              <Table data={endpointData} columns={columns} />
            </VStack>
          </Card>
        </StackItem>
      </HStack>
    </PageContainer>
  );
}
