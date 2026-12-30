import { createClient, SupabaseClient } from '@supabase/supabase-js';

let serverClient: SupabaseClient | null = null;

/**
 * Khởi tạo Supabase Client an toàn trên môi trường Node.js Server của Next.js
 * Sử dụng Service Role Key để truy xuất và cập nhật các bảng quản trị bảo mật (RLS)
 */
export function getSupabaseServerClient(): SupabaseClient | null {
  serverClient ??= createSupabaseServerClient();
  return serverClient;
}

/**
 * Tạo client mới, không dùng chung. Dùng cho đăng nhập: signInWithPassword gắn phiên người dùng
 * vào client, nếu dùng client dùng chung thì mọi truy vấn sau đó mất quyền service role.
 */
export function createSupabaseServerClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return null;
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
