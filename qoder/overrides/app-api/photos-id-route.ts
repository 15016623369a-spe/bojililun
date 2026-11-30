import { dayPhotoImage } from '@/lib/core/photos';
import { dataUrlToBytes } from '@/qoder/src/platform/upload-store';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return new Response(null, { status: 404 });
  const raw = dayPhotoImage(id);
  const parsed = raw ? dataUrlToBytes(raw) : null;
  if (!parsed) return new Response(null, { status: 404 });
  return new Response(parsed.bytes as unknown as BodyInit, {
    headers: { 'Content-Type': parsed.mime, 'Cache-Control': 'private, no-store' },
  });
}
