import { dayPhotoImage } from '@/lib/core/photos';

export const runtime = 'nodejs';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const image = Number.isSafeInteger(id) && id > 0 ? dayPhotoImage(id)?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/) : null;
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(Buffer.from(image[2], 'base64')), {
    headers: { 'Content-Type': image[1], 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
}
