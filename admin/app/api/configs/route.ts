import { NextResponse } from 'next/server';
import { internalError } from '@/lib/api-error';
import { getSupabaseServerClient } from '@/lib/supabase-server';

const DEFAULT_GATEWAY_URL = 'http://localhost:3001';
const CONFIG_RELOAD_TIMEOUT_MS = 2000;

const MIN_LLM_MAX_OUTPUT_TOKENS = 256;
const MAX_LLM_MAX_OUTPUT_TOKENS = 32768;
const MAX_PRONOUN_LENGTH = 20;

const ALLOWED_CONFIG_KEYS = new Set([
  'search_weights',
  'hybrid_search_weights',
  'confidence_threshold',
  'min_query_length',
  'stop_words',
  'stop_words_vietnamese',
  'llm_max_output_tokens',
  'chat_persona',
  'contract_policy_labor',
  'contract_policy_rental',
  'contract_policy_civil',
]);

const CONTRACT_POLICY_KEYS = new Set([
  'contract_policy_labor',
  'contract_policy_rental',
  'contract_policy_civil',
]);

function validateConfigEntry(key: string, value: unknown): string | null {
  if (!ALLOWED_CONFIG_KEYS.has(key)) {
    return `Khóa cấu hình "${key}" không được phép cập nhật.`;
  }

  if (key === 'confidence_threshold') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1) {
      return 'confidence_threshold phải là số hợp lệ trong khoảng (0, 1].';
    }
    return null;
  }

  if (key === 'min_query_length') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 50) {
      return 'min_query_length phải là số nguyên từ 1 đến 50.';
    }
    return null;
  }

  if (key === 'llm_max_output_tokens') {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < MIN_LLM_MAX_OUTPUT_TOKENS ||
      value > MAX_LLM_MAX_OUTPUT_TOKENS
    ) {
      return `llm_max_output_tokens phải là số nguyên từ ${MIN_LLM_MAX_OUTPUT_TOKENS} đến ${MAX_LLM_MAX_OUTPUT_TOKENS}.`;
    }
    return null;
  }

  if (key === 'stop_words' || key === 'stop_words_vietnamese') {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      value.some((w) => typeof w !== 'string' || !w.trim())
    ) {
      return `${key} phải là mảng các chuỗi từ dừng không rỗng.`;
    }
    return null;
  }

  if (key === 'chat_persona') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return 'chat_persona phải là object chứa assistantPronoun và userPronoun.';
    }
    const rec = value as Record<string, unknown>;
    const asst = typeof rec.assistantPronoun === 'string' ? rec.assistantPronoun.trim() : '';
    const usr = typeof rec.userPronoun === 'string' ? rec.userPronoun.trim() : '';
    if (!asst || !usr || asst.length > MAX_PRONOUN_LENGTH || usr.length > MAX_PRONOUN_LENGTH) {
      return `assistantPronoun và userPronoun phải là chuỗi không rỗng (tối đa ${MAX_PRONOUN_LENGTH} ký tự).`;
    }
    return null;
  }

  if (CONTRACT_POLICY_KEYS.has(key)) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return `${key} phải là object ContractPolicy hợp lệ.`;
    }
    const rec = value as Record<string, unknown>;
    if (typeof rec.title !== 'string' || !rec.title.trim()) {
      return `${key}.title phải là chuỗi không rỗng.`;
    }
    if (!Array.isArray(rec.limits)) {
      return `${key}.limits phải là mảng.`;
    }
    for (const lim of rec.limits) {
      if (
        typeof lim !== 'object' ||
        lim === null ||
        typeof (lim as Record<string, unknown>).metric !== 'string' ||
        !(lim as Record<string, unknown>).metric ||
        typeof (lim as Record<string, unknown>).threshold !== 'number' ||
        !Number.isFinite((lim as Record<string, unknown>).threshold) ||
        ((lim as Record<string, unknown>).threshold as number) < 0
      ) {
        return `${key}.limits chứa phần tử không hợp lệ (cần metric và threshold >= 0).`;
      }
    }
    if (rec.prohibitions !== undefined && !Array.isArray(rec.prohibitions)) {
      return `${key}.prohibitions phải là mảng.`;
    }
    if (rec.mandatoryClauses !== undefined && !Array.isArray(rec.mandatoryClauses)) {
      return `${key}.mandatoryClauses phải là mảng.`;
    }
    return null;
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return `${key} phải là object chứa các trọng số số học.`;
  }

  for (const [field, num] of Object.entries(value as Record<string, unknown>)) {
    if (typeof num !== 'number' || !Number.isFinite(num) || num < 0 || num > 10) {
      return `Trọng số "${field}" trong ${key} phải là số không âm hợp lệ.`;
    }
  }
  return null;
}

function resolveGatewayReloadUrl(): string | null {
  const rawBase =
    process.env.GATEWAY_URL ||
    process.env.NEXT_PUBLIC_API_GATEWAY_URL ||
    process.env.NEXT_PUBLIC_GATEWAY_URL ||
    DEFAULT_GATEWAY_URL;
  try {
    const url = new URL('/api/v1/search/reload-config', rawBase);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function GET() {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase Server Client chưa được cấu hình' }, { status: 500 });
  }

  const { data, error } = await supabase
    .from('system_configs')
    .select('*')
    .order('key', { ascending: true });

  if (error) {
    return internalError('configs GET', error);
  }

  const formatted = (data || []).map((row) => ({
    key: row.key,
    value: row.value,
    description: row.description,
    updated_at: row.updated_at,
  }));

  return NextResponse.json(formatted);
}

export async function PUT(request: Request) {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase Server Client chưa được cấu hình' }, { status: 500 });
  }

  try {
    const body = await request.json();
    const { key, value, skipReload } = body ?? {};

    if (typeof key !== 'string' || !key.trim() || value === undefined) {
      return NextResponse.json({ error: 'Thiếu key hoặc value' }, { status: 400 });
    }

    const validationError = validateConfigEntry(key.trim(), value);
    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const normalizedKey = key.trim();
    const updatedAt = new Date().toISOString();
    const table = supabase.from('system_configs') as unknown as {
      upsert?: (
        payload: { key: string; value: unknown; updated_at: string },
        opts: { onConflict: string }
      ) => Promise<{ error: { message: string } | null }>;
      update: (payload: { value: unknown; updated_at: string }) => {
        eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
      };
    };

    const writeRes =
      typeof table.upsert === 'function'
        ? await table.upsert({ key: normalizedKey, value, updated_at: updatedAt }, { onConflict: 'key' })
        : await table.update({ value, updated_at: updatedAt }).eq('key', normalizedKey);

    if (writeRes.error) {
      return internalError('configs PUT', writeRes.error);
    }

    // Best-effort hot-reload cấu hình trên Gateway nếu đang chạy (trừ khi skipReload === true)
    let gatewayReloaded = false;
    const reloadUrl = skipReload === true ? null : resolveGatewayReloadUrl();
    if (reloadUrl) {
      const headers: Record<string, string> = {};
      if (process.env.GATEWAY_ADMIN_SECRET) {
        headers['x-admin-token'] = process.env.GATEWAY_ADMIN_SECRET;
      }
      try {
        const reloadRes = await fetch(reloadUrl, {
          method: 'POST',
          headers,
          signal: AbortSignal.timeout(CONFIG_RELOAD_TIMEOUT_MS),
        });
        gatewayReloaded = reloadRes.ok;
      } catch {
        // Non-fatal nếu Gateway tạm thời chưa khởi động
      }
    }

    return NextResponse.json({ success: true, key: normalizedKey, value, gatewayReloaded });
  } catch (err) {
    console.error('[Admin API] configs PUT:', err);
    return NextResponse.json({ error: 'Dữ liệu không hợp lệ' }, { status: 400 });
  }
}
