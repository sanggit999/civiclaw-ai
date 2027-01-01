'use client';

import React, { useState, useEffect } from 'react';
import {
  VStack,
  HStack,
  Heading,
  Text,
  Card,
  Button,
  Badge,
  Table,
  Divider,
  StatusDot,
  StackItem,
} from '@astryxdesign/core';
import { StatCard } from '@/components/StatCard';
import { PageContainer } from '@/components/PageContainer';
import { LoadErrorBanner } from '@/components/LoadErrorBanner';
import {
  fetchChatSessions,
  fetchChatSessionMessages,
  ChatSessionAdminView,
  ChatMessageAdminView,
} from '@/lib/api-client';

interface SessionRow extends Record<string, unknown> {
  id: string;
  title: string;
  message_count: number;
  created_at: string;
  raw: ChatSessionAdminView;
}

export default function SessionsAuditPage() {
  const [sessions, setSessions] = useState<ChatSessionAdminView[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageAdminView[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [loadError, setLoadError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [messagesError, setMessagesError] = useState(false);
  const [reloadMessagesKey, setReloadMessagesKey] = useState(0);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const data = await fetchChatSessions();
      setSessions(data);
      setLoadError(false);
      setLoaded(true);
      if (data.length > 0 && !selectedSessionId) {
        setSelectedSessionId(data[0].id);
      }
    } catch {
      setSessions([]);
      setLoadError(true);
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  useEffect(() => {
    if (!selectedSessionId) return;
    // Phản hồi về sau khi đã chọn phiên khác thì bỏ, không hiện nhầm hội thoại
    let active = true;

    const loadMessages = async () => {
      setLoadingMessages(true);
      setMessagesError(false);
      setMessages([]);
      try {
        const msgs = await fetchChatSessionMessages(selectedSessionId);
        if (active) setMessages(msgs);
      } catch {
        if (active) setMessagesError(true);
      } finally {
        if (active) setLoadingMessages(false);
      }
    };

    loadMessages();
    return () => {
      active = false;
    };
  }, [selectedSessionId, reloadMessagesKey]);

  const selectedSession = sessions.find((s) => s.id === selectedSessionId);

  const totalSessions = sessions.length;
  const totalMessages = sessions.reduce((sum, s) => sum + s.messageCount, 0);

  const tableData: SessionRow[] = sessions.map((s) => ({
    id: s.id,
    title: s.title,
    message_count: s.messageCount,
    created_at: new Date(s.createdAt).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    }),
    raw: s,
  }));

  const columns = [
    {
      key: 'title',
      header: 'Tiêu đề phiên tư vấn',
      renderCell: (item: SessionRow) => (
        <VStack gap={1}>
          <Text type="body" style={{ fontWeight: 600, fontSize: '13px', color: '#F8FAFC' }}>
            {item.title}
          </Text>
          <Text
            type="supporting"
            style={{
              fontSize: '11px',
              fontFamily: 'var(--font-family-code)',
              color: '#64748B',
            }}
          >
            {item.id}
          </Text>
        </VStack>
      ),
    },
    {
      key: 'message_count',
      header: 'Lượt tin',
      renderCell: (item: SessionRow) => (
        <Badge label={`${item.message_count} tin`} variant="blue" />
      ),
    },
    {
      key: 'created_at',
      header: 'Khởi tạo',
      renderCell: (item: SessionRow) => (
        <Text
          type="supporting"
          style={{
            fontSize: '12px',
            color: '#94A3B8',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {item.created_at}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      renderCell: (item: SessionRow) => (
        <Button
          label={selectedSessionId === item.id ? 'Đang chọn' : 'Chi tiết'}
          variant={selectedSessionId === item.id ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setSelectedSessionId(item.id)}
        />
      ),
    },
  ];

  return (
    <PageContainer
      title="Kiểm Toán Phiên Hỏi Đáp & Căn Cứ Trích Dẫn (Chat CRM)"
      description="Giám sát các phiên tư vấn pháp luật của công dân, kiểm toán độ tin cậy trích dẫn 100% nguồn luật chính thống và ngăn ngừa ảo giác AI."
      headerEndContent={
        <Button
          label={loadingSessions ? 'Đang cập nhật...' : 'Làm mới'}
          variant="secondary"
          size="sm"
          onClick={loadSessions}
        />
      }
    >
      {loadError ? (
        <LoadErrorBanner message="Không tải được danh sách phiên tư vấn." onRetry={loadSessions} />
      ) : !loaded ? (
        <Text type="supporting">Đang tải phiên tư vấn...</Text>
      ) : (
        <>
      {/* Chỉ số CRM hội thoại */}
      <HStack gap={3} wrap="wrap">
        <StackItem size="fill">
          <StatCard
            icon="💬"
            title="Tổng Phiên Tư Vấn"
            value={totalSessions}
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
            value={totalMessages}
            unit="tin nhắn"
            subtitle="Gồm câu hỏi công dân và phản hồi AI Gateway"
            badgeLabel="ĐA LƯỢT"
            badgeVariant="blue"
          />
        </StackItem>
      </HStack>

      {/* Bố cục Split-View: Trái = Danh sách phiên, Phải = Luồng hội thoại & Căn cứ kiểm toán */}
      <HStack gap={4} vAlign="start" wrap="wrap">
        {/* Cột trái: Danh sách phiên */}
        <StackItem size="fill" style={{ minWidth: '450px' }}>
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
                  Danh Sách Phiên Tư Vấn Gần Đây
                </Heading>
                <Badge label={`${sessions.length} phiên`} variant="teal" />
              </HStack>
              {sessions.length === 0 ? (
                <Text type="supporting">Chưa có phiên nào.</Text>
              ) : (
                <Table data={tableData} columns={columns} />
              )}
            </VStack>
          </Card>
        </StackItem>

        {/* Cột phải: Khung hội thoại & Căn cứ trích dẫn */}
        <StackItem size="fill" style={{ minWidth: '480px' }}>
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
                <StackItem size="fill">
                  <VStack gap={1}>
                    <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                      {selectedSession?.title || 'Chi Tiết Phiên Tư Vấn'}
                    </Heading>
                    <Text
                      type="supporting"
                      style={{
                        fontSize: '11px',
                        fontFamily: 'var(--font-family-code)',
                        color: '#64748B',
                      }}
                    >
                      ID: {selectedSessionId || 'Chưa chọn'}
                    </Text>
                  </VStack>
                </StackItem>
                <Badge
                  label={loadingMessages ? 'Đang tải...' : `${messages.length} Tin nhắn`}
                  variant="blue"
                />
              </HStack>

              <Divider style={{ borderColor: 'rgba(255, 255, 255, 0.08)' }} />

              {/* Danh sách tin nhắn */}
              <VStack gap={3}>
                {messagesError && (
                  <LoadErrorBanner
                    message="Không tải được tin nhắn của phiên này."
                    onRetry={() => setReloadMessagesKey((k) => k + 1)}
                  />
                )}
                {!messagesError && messages.length === 0 && !loadingMessages && (
                  <Text type="supporting" style={{ color: '#94A3B8' }}>Chưa có tin nhắn trong phiên này.</Text>
                )}

                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <Card
                      key={msg.id}
                      padding={3}
                      style={{
                        borderLeft: isUser ? '3px solid #2563EB' : '3px solid #10B981',
                        backgroundColor: isUser ? 'rgba(37, 99, 235, 0.06)' : 'rgba(16, 185, 129, 0.06)',
                        border: isUser ? '1px solid rgba(37, 99, 235, 0.2)' : '1px solid rgba(16, 185, 129, 0.2)',
                        borderRadius: '8px',
                      }}
                    >
                      <VStack gap={2}>
                        <HStack gap={2} vAlign="center">
                          <StatusDot
                            variant={isUser ? 'neutral' : 'success'}
                            label={isUser ? 'Công dân' : 'AI Assistant'}
                          />
                          <Badge
                            label={isUser ? 'Công Dân (Người Hỏi)' : 'Trợ Lý CivicLaw AI'}
                            variant={isUser ? 'blue' : 'success'}
                          />
                          <Text
                            type="supporting"
                            style={{
                              fontSize: '11.5px',
                              color: '#64748B',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {new Date(msg.createdAt).toLocaleTimeString('vi-VN')}
                          </Text>
                          {!isUser && (
                            <Badge
                              label={msg.isGrounded ? '✓ 100% Grounded' : '⚠ Cần Kiểm Tra'}
                              variant={msg.isGrounded ? 'success' : 'warning'}
                            />
                          )}
                        </HStack>

                        <Text
                          type="body"
                          style={{
                            whiteSpace: 'pre-line',
                            lineHeight: '1.6',
                            fontSize: '13.5px',
                            color: '#F8FAFC',
                          }}
                        >
                          {msg.content}
                        </Text>

                        {isUser && msg.standaloneQuery && (
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Badge label="Truy vấn chuẩn hóa" variant="teal" />
                            <Text
                              type="supporting"
                              style={{
                                fontSize: '12px',
                                fontFamily: 'var(--font-family-code)',
                                color: '#94A3B8',
                              }}
                            >
                              {msg.standaloneQuery}
                            </Text>
                          </HStack>
                        )}

                        {/* Danh sách thẻ trích dẫn nguồn luật */}
                        {!isUser && msg.citations && msg.citations.length > 0 && (
                          <VStack
                            gap={1}
                            style={{
                              marginTop: '8px',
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
                              CĂN CỨ PHÁP LÝ ĐỐI SOÁT:
                            </Text>
                            <HStack gap={2} wrap="wrap">
                              {msg.citations.map((c, i) => {
                                const citationLabel =
                                  c.fullReference ||
                                  [
                                    c.point,
                                    c.clause || c.clauseNumber,
                                    c.article || c.articleNumber,
                                    c.docNumber || c.documentNumber,
                                  ]
                                    .filter(Boolean)
                                    .join(' ') ||
                                  'Văn bản luật';
                                return <Badge key={i} label={citationLabel} variant="teal" />;
                              })}
                            </HStack>
                          </VStack>
                        )}
                      </VStack>
                    </Card>
                  );
                })}
              </VStack>
            </VStack>
          </Card>
        </StackItem>
      </HStack>
        </>
      )}
    </PageContainer>
  );
}
