'use client';

import React from 'react';
import { HStack, StackItem, VStack } from '@astryxdesign/core';
import { StatCard } from '@/components/StatCard';
import { LoadErrorBanner } from '@/components/LoadErrorBanner';
import type { AdminSystemStats } from '@/lib/api-client';

/** Hiện khi chưa đọc được số liệu; không suy ra từ danh sách vì danh sách bị cắt */
const UNKNOWN_VALUE = '—';

export interface SessionTotalsProps {
  /** null khi đang tải hoặc đọc lỗi */
  stats: AdminSystemStats | null;
  failed: boolean;
  onRetry: () => void;
}

/** Hai thẻ tổng của trang /sessions, lấy số đếm thật từ /api/stats */
export function SessionTotals({ stats, failed, onRetry }: SessionTotalsProps) {
  return (
    <VStack gap={3}>
      {failed && <LoadErrorBanner message="Không tải được số liệu tổng." onRetry={onRetry} />}
      <HStack gap={3} wrap="wrap">
        <StackItem size="fill">
          <StatCard
            icon="💬"
            title="Tổng Phiên Tư Vấn"
            value={stats?.chatSessionsCount ?? UNKNOWN_VALUE}
            unit="phiên"
            subtitle="Lưu trữ an toàn trong bảng chat_sessions"
            badgeLabel="LƯỢNG TRUY CẬP"
            badgeVariant="teal"
          />
        </StackItem>
        <StackItem size="fill">
          <StatCard
            icon="📨"
            title="Tổng Tin Nhắn Tương Tác"
            value={stats?.chatMessagesCount ?? UNKNOWN_VALUE}
            unit="tin nhắn"
            subtitle="Gồm câu hỏi công dân và phản hồi AI Gateway"
            badgeLabel="ĐA LƯỢT"
            badgeVariant="blue"
          />
        </StackItem>
      </HStack>
    </VStack>
  );
}
