import { NextResponse } from 'next/server';
import { internalError } from '@/lib/api-error';
import { getSupabaseServerClient } from '@/lib/supabase-server';

const ALLOWED_GAP_STATUSES = new Set(['unreviewed', 'resolved', 'ignored']);

export async function GET() {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase Server Client chưa được cấu hình' }, { status: 500 });
  }

  const { data, error } = await supabase
    .from('unresolved_queries')
    .select('*')
    .order('hit_count', { ascending: false });

  if (error) {
    return internalError('gaps GET', error);
  }

  const domainMap: Record<string, string> = {
    HOUSING: 'Nhà ở',
    TRAFFIC: 'Giao thông',
    LABOR: 'Lao động',
    SOCIAL_INSURANCE: 'Bảo hiểm xã hội',
    CIVIL: 'Dân sự',
  };

  const formatted = (data || []).map((row) => ({
    id: String(row.id),
    query_text: row.query_text,
    domain: domainMap[row.domain_guess] || row.domain_guess || 'Chưa phân loại',
    hit_count: row.hit_count,
    status: row.status,
    created_at: row.created_at,
  }));

  return NextResponse.json(formatted);
}

export async function PATCH(request: Request) {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase Server Client chưa được cấu hình' }, { status: 500 });
  }

  try {
    const body = await request.json();
    const { id, status } = body ?? {};

    if ((typeof id !== 'string' && typeof id !== 'number') || !String(id).trim()) {
      return NextResponse.json({ error: 'Thiếu hoặc sai định dạng id' }, { status: 400 });
    }
    if (typeof status !== 'string' || !ALLOWED_GAP_STATUSES.has(status)) {
      return NextResponse.json(
        { error: 'Trạng thái phải thuộc: unreviewed, resolved, ignored' },
        { status: 400 }
      );
    }

    const rawId = String(id).trim();
    if (!/^[a-zA-Z0-9_-]+$/.test(rawId)) {
      return NextResponse.json({ error: 'Định dạng id không hợp lệ' }, { status: 400 });
    }
    const normalizedId: string | number = /^\d+$/.test(rawId) ? Number(rawId) : rawId;

    const { error } = await supabase
      .from('unresolved_queries')
      .update({
        status,
        updated_at: new Date().toISOString(),
      })
      .eq('id', normalizedId);

    if (error) {
      return internalError('gaps PATCH', error);
    }

    return NextResponse.json({ success: true, id: rawId, status });
  } catch (err) {
    console.error('[Admin API] gaps PATCH:', err);
    return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
  }
}
