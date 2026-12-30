import { NextResponse } from 'next/server';

/** Thông báo chung cho lỗi 500; chi tiết chỉ nằm trong log máy chủ */
const INTERNAL_ERROR_MESSAGE = 'Hệ thống gặp sự cố. Vui lòng thử lại sau.';

export function internalError(context: string, error: unknown): NextResponse {
  console.error(`[Admin API] ${context}:`, error);
  return NextResponse.json({ error: INTERNAL_ERROR_MESSAGE }, { status: 500 });
}
