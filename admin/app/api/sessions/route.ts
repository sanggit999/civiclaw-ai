import { NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase-server';

export interface ChatSessionAdminView {
  id: string;
  title: string;
  userId?: string | null;
  messageCount: number;
  lastMessageSnippet?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageAdminView {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  standaloneQuery?: string | null;
  citations: Array<{
    docNumber?: string;
    article?: string;
    clause?: string;
    point?: string;
    fullReference?: string;
    documentNumber?: string;
    articleNumber?: string;
    clauseNumber?: string;
    title?: string;
  }>;
  isGrounded: boolean;
  createdAt: string;
}

/** Trả 503 với thông báo chung; lỗi gốc chỉ ghi ở log server */
function loadFailed(cause: unknown) {
  console.error('[api/sessions] Không đọc được dữ liệu:', cause);
  return NextResponse.json({ error: 'Không tải được dữ liệu phiên tư vấn.' }, { status: 503 });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get('id');

  const supabase = getSupabaseServerClient();
  if (!supabase) return loadFailed('Supabase chưa được cấu hình');

  // 1. Trường hợp truy vấn tin nhắn chi tiết của 1 Session
  if (sessionId) {
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('session_id', sessionId)
        .order('created_at', { ascending: true });

      if (error) return loadFailed(error);

      const formatted: ChatMessageAdminView[] = (data ?? []).map((msg) => ({
        id: String(msg.id),
        sessionId: String(msg.session_id),
        role: msg.role,
        content: msg.content,
        standaloneQuery: msg.standalone_query,
        citations: Array.isArray(msg.citations) ? msg.citations : [],
        isGrounded: msg.is_grounded ?? true,
        createdAt: msg.created_at,
      }));

      return NextResponse.json(formatted);
    } catch (cause: unknown) {
      return loadFailed(cause);
    }
  }

  // 2. Trường hợp truy vấn danh sách tất cả các Sessions
  try {
    const { data: sessions, error } = await supabase
      .from('chat_sessions')
      .select('id, title, user_id, created_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(30);

    if (error) return loadFailed(error);

    // Đếm số lượng tin nhắn cho từng session
    const formattedSessions: ChatSessionAdminView[] = await Promise.all(
      (sessions ?? []).map(async (s) => {
        const { count, error: countError } = await supabase
          .from('chat_messages')
          .select('*', { count: 'exact', head: true })
          .eq('session_id', s.id);
        if (countError) throw countError;

        return {
          id: String(s.id),
          title: s.title || 'Phiên tư vấn pháp luật',
          userId: s.user_id,
          messageCount: count ?? 0,
          createdAt: s.created_at,
          updatedAt: s.updated_at,
        };
      })
    );

    return NextResponse.json(formattedSessions);
  } catch (cause: unknown) {
    return loadFailed(cause);
  }
}
