import { NextResponse } from 'next/server';
import { verifyAdminCredentials, createSessionToken } from '@/lib/auth-service';
import { DEFAULT_AUTH_CONFIG } from '@/lib/auth-types';
import { createLoginThrottle } from '@/lib/login-throttle';

/** Độ dài tối đa của địa chỉ email; chặn khoá đếm phình to */
const MAX_EMAIL_LENGTH = 254;

/** Chỉ nhận ASCII in được: ký tự như 'İ' đổi chữ thường thành chuỗi khác, tạo bộ đếm riêng */
const ASCII_ONLY = /^[\x20-\x7e]+$/;

const throttle = createLoginThrottle();

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const { email, password } = body ?? {};
    if (
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      !email ||
      !password
    ) {
      return NextResponse.json(
        { success: false, error: 'Vui lòng cung cấp đầy đủ email và mật khẩu.' },
        { status: 400 }
      );
    }

    if (email.length > MAX_EMAIL_LENGTH || !ASCII_ONLY.test(email.trim())) {
      return NextResponse.json(
        { success: false, error: 'Email không hợp lệ. Vui lòng kiểm tra lại (không dùng dấu).' },
        { status: 400 }
      );
    }

    // Cùng một khoá cho mọi cách viết hoa/khoảng trắng của một email
    const throttleKey = email.trim().toLowerCase();
    const { allowed, retryAfterSeconds } = throttle.attempt(throttleKey);
    if (!allowed) {
      const minutes = Math.ceil(retryAfterSeconds / 60);
      return NextResponse.json(
        { success: false, error: `Thử sai quá nhiều lần. Thử lại sau ${minutes} phút.` },
        { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
      );
    }

    const result = await verifyAdminCredentials({ email, password });

    if (!result.success || !result.user) {
      return NextResponse.json(
        { success: false, error: result.error || 'Đăng nhập không thành công.' },
        { status: 401 }
      );
    }

    throttle.reset(throttleKey);
    const token = createSessionToken(result.user);
    const response = NextResponse.json({
      success: true,
      user: result.user,
    });

    response.cookies.set({
      name: DEFAULT_AUTH_CONFIG.sessionCookieName,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: DEFAULT_AUTH_CONFIG.sessionDurationSeconds,
    });

    return response;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Yêu cầu không hợp lệ. Vui lòng cung cấp email và mật khẩu.' },
      { status: 400 }
    );
  }
}
