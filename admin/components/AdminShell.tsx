'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Theme,
  AppShell,
  TopNav,
  SideNav,
  SideNavItem,
  Breadcrumbs,
  BreadcrumbItem,
  Avatar,
  StatusDot,
  HStack,
  VStack,
  Badge,
  Text,
  Divider,
  Section,
  Button,
} from '@astryxdesign/core';
import { themes, defaultThemeSlug } from '../astryx-themes';
import { GlobalSearchInput } from './GlobalSearchInput';
import { fetchCurrentUser, fetchGatewayHealth, logoutAdmin, GatewayHealthResponse } from '@/lib/api-client';

/** Chu kỳ hỏi lại trạng thái gateway cho chấm trên header */
const HEALTH_POLL_MS = 30_000;

/** Chữ và màu của chấm trạng thái theo kết quả /health */
function gatewayStatus(health: GatewayHealthResponse | null) {
  if (!health) return { label: 'Đang kiểm tra', variant: 'neutral' as const };
  if (health.unreachable) return { label: 'Mất kết nối', variant: 'error' as const };
  if (health.status !== 'ok') return { label: 'Suy giảm', variant: 'warning' as const };
  return { label: 'Online', variant: 'success' as const };
}

interface CurrentUser {
  id?: string;
  email: string;
  role: string;
  fullName: string;
}

const ROUTE_CONFIG: Record<string, { name: string }> = {
  '/': { name: 'Tổng Quan Gateway' },
  '/sessions': { name: 'Kiểm Toán Phiên AI' },
  '/laws': { name: 'Tra Cứu Kho Luật' },
  '/gaps': { name: 'Khoảng Trống Tri Thức' },
  '/contracts': { name: 'Thử Nghiệm Hợp Đồng' },
  '/chat': { name: 'Sân Thử Nghiệm Hỏi Đáp AI (Playground)' },
  '/configs': { name: 'Cấu Hình Động Hệ Thống' },
};

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [health, setHealth] = useState<GatewayHealthResponse | null>(null);

  useEffect(() => {
    if (pathname === '/login') return;

    // Đổi trang thì bỏ phản hồi của lượt hỏi cũ, không để nó đè trạng thái mới
    let active = true;
    const check = () =>
      void fetchGatewayHealth().then((result) => {
        if (active) setHealth(result);
      });
    check();
    const timer = setInterval(check, HEALTH_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pathname]);

  // Lấy thông tin phiên người dùng hiện tại
  useEffect(() => {
    if (pathname === '/login') return;

    fetchCurrentUser()
      .then((data) => {
        if (data?.authenticated && data?.user) {
          setCurrentUser(data.user);
        }
      })
      .catch(() => {});
  }, [pathname]);

  const handleLogout = async () => {
    try {
      await logoutAdmin();
    } finally {
      window.location.href = '/login';
    }
  };

  // Trang /login hiển thị độc lập, không bọc bởi AppShell
  if (pathname === '/login') {
    return (
      <Theme theme={themes[defaultThemeSlug]}>
        <Section padding={0} style={{ minHeight: '100vh', width: '100%', backgroundColor: '#090D16' }}>
          {children}
        </Section>
      </Theme>
    );
  }

  const status = gatewayStatus(health);
  const currentRoute = ROUTE_CONFIG[pathname] || { group: 'Hệ Thống', name: 'Quản Trị' };

  // TopNav chuẩn SaaS / Enterprise Header: Breadcrumbs + Omni-Search + User Profile
  const topNav = (
    <TopNav
      label="CivicLaw Application Navigation"
      startContent={
        <HStack gap={3} vAlign="center">
          {/* Logo, Thương hiệu & Cổng Quản Trị Nội Bộ đẩy lên Header */}
          <Link href="/" style={{ textDecoration: 'none', color: 'inherit' }}>
            <HStack gap={2} vAlign="center" style={{ cursor: 'pointer', paddingRight: '4px' }}>
              <span style={{ fontSize: '18px', lineHeight: 1 }}>🏛️</span>
              <VStack gap={0}>
                <HStack gap={1.5} vAlign="center">
                  <Text type="body" style={{ fontWeight: 700, fontSize: '13px', letterSpacing: '-0.02em', color: '#F8FAFC', lineHeight: 1.2 }}>
                    CivicLaw AI
                  </Text>
                  <Badge label="v1.0" variant="blue" />
                </HStack>
                <Text type="supporting" style={{ fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#94A3B8', fontWeight: 600, lineHeight: 1.2 }}>
                  CỔNG QUẢN TRỊ NỘI BỘ
                </Text>
              </VStack>
            </HStack>
          </Link>

          {/* Divider ngăn cách thương hiệu và Breadcrumbs */}
          <Divider orientation="vertical" style={{ height: '20px', backgroundColor: 'rgba(255, 255, 255, 0.15)' }} />

          {/* Breadcrumbs dẫn hướng */}
          <Breadcrumbs variant="supporting">
            <BreadcrumbItem href="/">CivicLaw AI</BreadcrumbItem>
            <BreadcrumbItem isCurrent>{currentRoute.name}</BreadcrumbItem>
          </Breadcrumbs>
        </HStack>
      }
      centerContent={<GlobalSearchInput />}
      endContent={
        <HStack gap={3} vAlign="center">
          {/* Trạng thái Gateway trực tiếp - duy nhất một nơi trên thanh header */}
          <HStack gap={1} vAlign="center">
            <StatusDot variant={status.variant} label={status.label} />
            <Text type="supporting" style={{ fontSize: '11px' }}>{status.label}</Text>
            <Badge label="Gateway" variant="teal" />
          </HStack>

          <Divider orientation="vertical" style={{ height: '16px' }} />

          {/* User Profile Avatar chuẩn Enterprise & Nút Đăng xuất */}
          <HStack gap={2} vAlign="center">
            {currentUser && (
              <>
                <Avatar
                  name={currentUser.fullName}
                  size="sm"
                  shape="circle"
                  status={<StatusDot variant="success" label="Active" />}
                />
                <VStack gap={0}>
                  <Text type="body" style={{ fontSize: '12px', fontWeight: 600, lineHeight: 1.2 }}>
                    {currentUser.fullName}
                  </Text>
                  <Text type="supporting" style={{ fontSize: '11px', lineHeight: 1.2 }}>
                    {currentUser.email}
                  </Text>
                </VStack>
              </>
            )}

            <Button
              label="Đăng xuất"
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              style={{
                fontSize: '11px',
                paddingBlock: '4px',
                paddingInline: '8px',
                marginLeft: '4px',
                cursor: 'pointer',
              }}
            />
          </HStack>
        </HStack>
      }
    />
  );

  // SideNav phẳng (flat list), loại bỏ toàn bộ group thừa, tăng kích thước menu item
  const sideNav = (
    <SideNav
      footer={
        <Section padding={3} style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
          <Text type="supporting" style={{ fontSize: '11.5px', textAlign: 'center', display: 'block', color: '#64748B' }}>
            CivicLaw AI • Grounded Legal Assistant
          </Text>
        </Section>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', paddingBlock: '8px' }}>
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>⚡</span>}
          label="Tổng quan Gateway"
          href="/"
          isSelected={pathname === '/'}
        />
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>💬</span>}
          label="Kiểm toán Phiên AI"
          href="/sessions"
          isSelected={pathname === '/sessions'}
        />
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>📚</span>}
          label="Tra cứu Kho Luật"
          href="/laws"
          isSelected={pathname === '/laws'}
        />
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>⚠️</span>}
          label="Khoảng trống Tri thức"
          href="/gaps"
          isSelected={pathname === '/gaps'}
          endContent={<Badge label="Triage" variant="warning" />}
        />
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>⚖️</span>}
          label="Thử nghiệm Hợp đồng"
          href="/contracts"
          isSelected={pathname === '/contracts'}
          endContent={<Badge label="AI" variant="blue" />}
        />
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>🤖</span>}
          label="Trợ lý Hỏi đáp (Playground)"
          href="/chat"
          isSelected={pathname === '/chat'}
          endContent={<Badge label="AI" variant="teal" />}
        />
        <SideNavItem
          size="lg"
          icon={<span style={{ fontSize: '18px', marginRight: '6px' }}>⚙️</span>}
          label="Cấu hình Hệ thống"
          href="/configs"
          isSelected={pathname === '/configs'}
        />
      </div>
    </SideNav>
  );

  return (
    <Theme theme={themes[defaultThemeSlug]}>
      <AppShell
        height="fill"
        variant="elevated"
        contentPadding={0}
        topNav={topNav}
        sideNav={sideNav}
      >
        <Section padding={0} style={{ scrollbarGutter: 'stable', minHeight: '100%' }}>
          {children}
        </Section>
      </AppShell>
    </Theme>
  );
}
