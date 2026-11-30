import { NextResponse } from 'next/server';
import { addDayPhoto, deleteDayPhoto, type PhotoKind } from '@/lib/core/photos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 记下一张体态 / 训练照片（「这一餐」的照片走 /api/ledger 的拍照识别） */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { request_id?: string; kind?: PhotoKind; image?: string; note?: string; weight_kg?: number | null };
    const id = addDayPhoto({ requestId: String(b.request_id ?? ''), kind: b.kind as PhotoKind, image: String(b.image ?? ''), note: b.note, weightKg: b.weight_kg ?? null });
    return NextResponse.json({ id });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!Number.isSafeInteger(id) || id < 1 || !deleteDayPhoto(id)) return NextResponse.json({ error: '这张照片已经不在了' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
