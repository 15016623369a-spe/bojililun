import { getDb } from '@/lib/db';
import { dataUrlToBytes } from '@/qoder/src/platform/upload-store';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id < 1) return new Response(null, { status: 404 });
  const row = getDb().prepare(`SELECT p.image FROM ledger_photos p
    JOIN entries e ON e.id = p.entry_id WHERE p.entry_id = ? AND e.user_id = 'local' AND e.is_deleted = 0`).get(id) as { image?: string } | undefined;
  const parsed = row?.image ? dataUrlToBytes(String(row.image)) : null;
  if (!parsed) return new Response(null, { status: 404 });
  return new Response(parsed.bytes as unknown as BodyInit, {
    headers: { 'Content-Type': parsed.mime, 'Cache-Control': 'private, no-store' },
  });
}
