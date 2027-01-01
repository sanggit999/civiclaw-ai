'use client';

import React from 'react';
import { Banner, Button } from '@astryxdesign/core';

/** Báo lỗi tải dữ liệu kèm nút thử lại; dùng thay cho mọi dữ liệu thay thế */
export function LoadErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  const retryButton = <Button label="Thử lại" variant="secondary" size="sm" onClick={onRetry} />;

  return (
    <Banner status="error" title="Không tải được dữ liệu" description={message} endContent={retryButton} />
  );
}
