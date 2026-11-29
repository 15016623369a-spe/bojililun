import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { BACKDROP_COOKIE, backdropUrl } from '@/lib/backdrop-preference';
import { clearBackdropUploads, dataUrlToBytes, putUpload } from '@/qoder/src/platform/upload-store';

const MAX_BYTES = 6 * 1024 * 1024;
const YEAR = 60 * 60 * 24 * 365;

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { image?: unknown } | null;
  const raw = typeof body?.image === 'string' ? body.image : '';
  const parsed = raw.startsWith('data:image/jpeg;base64,') ? dataUrlToBytes(raw) : null;
  if (!parsed) return NextResponse.json({ error: '只支持 JPEG 图片' }, { status: 400 });
  if (!parsed.bytes.length || parsed.bytes.length > MAX_BYTES) {
    return NextResponse.json({ error: '图片太大了，换一张小一点的' }, { status: 413 });
  }
  const name = `bg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.jpg`;
  putUpload(name, raw);
  clearBackdropUploads(name);
  (await cookies()).set(BACKDROP_COOKIE, name, { path: '/', maxAge: YEAR, sameSite: 'lax' });
  return NextResponse.json({ name, url: backdropUrl(name) });
}

export async function DELETE() {
  clearBackdropUploads();
  (await cookies()).delete(BACKDROP_COOKIE);
  return NextResponse.json({ ok: true });
}
