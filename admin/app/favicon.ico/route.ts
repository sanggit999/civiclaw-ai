import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

const FALLBACK_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <rect width="32" height="32" rx="8" fill="#0F172A"/>
  <path d="M16 6v18M10 24h12M8 12h16M10 12l-3 6h6l-3-6zm12 0l-3 6h6l-3-6z" stroke="#10B981" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

export async function GET() {
  const candidates = [
    path.join(process.cwd(), 'app', 'icon.svg'),
    path.join(process.cwd(), 'admin', 'app', 'icon.svg'),
  ];
  const resolved = candidates.find((p) => fs.existsSync(p));
  const svg = resolved ? fs.readFileSync(resolved, 'utf-8') : FALLBACK_ICON;
  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
