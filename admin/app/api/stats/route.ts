import { NextResponse } from 'next/server';
import { getSupabaseServerClient } from '@/lib/supabase-server';

export interface AdminSystemStats {
  legalChunksCount: number;
  unresolvedQueriesCount: number;
  unresolvedPendingCount: number;
  systemConfigsCount: number;
  chatSessionsCount: number;
  chatMessagesCount: number;
  groundedRatioPercent: number | null;
  lastUpdated: string;
}

/** Trả 503 với thông báo chung; lỗi gốc chỉ ghi ở log server */
function loadFailed(cause: unknown) {
  console.error('[api/stats] Không đọc được số liệu:', cause);
  return NextResponse.json({ error: 'Không tải được số liệu thống kê.' }, { status: 503 });
}

/**
 * Route Handler cung cấp số liệu thống kê tổng hợp của 5 bảng cơ sở dữ liệu
 * Dành riêng cho bảng điều khiển quản trị CivicLaw AI
 */
export async function GET() {
  const supabase = getSupabaseServerClient();
  if (!supabase) return loadFailed('Supabase chưa được cấu hình');

  try {
    const count = (table: string) => supabase.from(table).select('*', { count: 'exact', head: true });

    // Truy vấn song song số lượng bản ghi của 5 bảng
    const results = await Promise.all([
      count('legal_chunks'),
      count('unresolved_queries'),
      count('unresolved_queries').eq('status', 'unreviewed'),
      count('system_configs'),
      count('chat_sessions'),
      count('chat_messages'),
      // Chỉ câu trả lời của trợ lý mới có chuyện "có căn cứ"; tin người dùng mặc định is_grounded = true
      count('chat_messages').eq('role', 'assistant'),
      count('chat_messages').eq('role', 'assistant').eq('is_grounded', true),
    ]);

    // Một phép đếm hỏng là hỏng cả bảng số liệu: không thay bằng số mặc định
    const failed = results.find((r) => r.error || r.count === null);
    if (failed) return loadFailed(failed.error ?? 'Phép đếm không trả kết quả');

    const [chunks, gapsTotal, gapsPending, configs, sessions, messages, answers, grounded] = results.map(
      (r) => r.count as number
    );

    const stats: AdminSystemStats = {
      legalChunksCount: chunks,
      unresolvedQueriesCount: gapsTotal,
      unresolvedPendingCount: gapsPending,
      systemConfigsCount: configs,
      chatSessionsCount: sessions,
      chatMessagesCount: messages,
      groundedRatioPercent: answers > 0 ? Math.round((grounded / answers) * 100) : null,
      lastUpdated: new Date().toISOString(),
    };

    return NextResponse.json(stats);
  } catch (cause: unknown) {
    return loadFailed(cause);
  }
}
