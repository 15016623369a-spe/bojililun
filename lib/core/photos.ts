import type { DatabaseSync } from 'node:sqlite';
import { getDb } from '../db';
import { localDay, saveBatch } from '../ledger';

/**
 * 照片记录（11 月 30 日）：「这一餐」的照片跟着饮食卡存在 ledger_photos；
 * 体态、训练这两类不是饮食，单独存在 day_photos，按天出现在记录页和月历的某一天里。
 * 图片和饮食照片一样以压缩后的 data URL 存在数据库里，只给本机用户看。
 */
export type PhotoKind = 'body' | 'training';
export const PHOTO_KINDS: Record<PhotoKind, string> = { body: '体态', training: '训练' };

export type DayPhoto = {
  id: number;
  date: string;
  logged_at: string;
  kind: PhotoKind;
  note: string | null;
  /** 当天称的体重（体态照片对比用），没称为 null */
  weight: number | null;
};

const ready = new WeakSet<DatabaseSync>();
function db(): DatabaseSync {
  const d = getDb();
  if (!ready.has(d)) {
    d.exec(`CREATE TABLE IF NOT EXISTS day_photos(
      id INTEGER PRIMARY KEY, user_id TEXT NOT NULL, date TEXT NOT NULL, logged_at TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('body','training')), image TEXT NOT NULL, note TEXT,
      request_key TEXT NOT NULL, UNIQUE(user_id, request_key));
      CREATE INDEX IF NOT EXISTS day_photos_date ON day_photos(user_id, date, logged_at);`);
    ready.add(d);
  }
  return d;
}

const IMAGE = /^data:image\/(jpeg|png|webp);base64,/;

/** 记下一张体态 / 训练照片；体态照片顺手填了体重时同时记一条体重 */
export function addDayPhoto(input: { requestId: string; kind: PhotoKind; image: string; note?: string | null; weightKg?: number | null }) {
  if (!input.requestId || input.requestId.length > 200) throw Error('请求无效，请重试');
  if (!(input.kind in PHOTO_KINDS)) throw Error('请选择照片类别');
  if (typeof input.image !== 'string' || !IMAGE.test(input.image)) throw Error('照片格式无效');
  if (input.image.length > 6_000_000) throw Error('照片过大，请重新选择');
  const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 200) : null;
  const weight = input.weightKg == null ? null : Number(input.weightKg);
  if (weight !== null && !(weight >= 20 && weight <= 400)) throw Error('体重请填 20–400 kg 之间的数');
  const d = db();
  const stamp = new Date().toISOString();
  const date = localDay(stamp);
  const existing = d.prepare('SELECT id FROM day_photos WHERE user_id = ? AND request_key = ?').get('local', input.requestId) as { id: number } | undefined;
  if (existing) return existing.id;
  const id = Number(d.prepare('INSERT INTO day_photos(user_id,date,logged_at,kind,image,note,request_key) VALUES(?,?,?,?,?,?,?)')
    .run('local', date, stamp, input.kind, input.image, note, input.requestId).lastInsertRowid);
  if (weight !== null) {
    saveBatch(d, 'local', `${input.requestId}/weight`, 'manual', [{
      logged_at: stamp, confidence: 'exact', raw_text: null, note: null, feeling_tags: [],
      entry_type: 'body_metrics', summary_title: '体重', weight_kg: weight,
    }]);
  }
  return id;
}

export function deleteDayPhoto(id: number) {
  return db().prepare('DELETE FROM day_photos WHERE id = ? AND user_id = ?').run(id, 'local').changes > 0;
}

export function dayPhotoImage(id: number): string | null {
  const row = db().prepare('SELECT image FROM day_photos WHERE id = ? AND user_id = ?').get(id, 'local') as { image: string } | undefined;
  return row?.image ?? null;
}

function weightOn(date: string): number | null {
  const row = db().prepare(`SELECT weight_kg FROM body_metrics WHERE user_id = ? AND date = ? ORDER BY logged_at LIMIT 1`).get('local', date) as { weight_kg: number } | undefined;
  return row?.weight_kg ?? null;
}

const toPhoto = (r: { id: number; date: string; logged_at: string; kind: PhotoKind; note: string | null }): DayPhoto => ({
  id: r.id, date: r.date, logged_at: r.logged_at, kind: r.kind, note: r.note, weight: r.kind === 'body' ? weightOn(r.date) : null,
});

/** 某一天的体态 / 训练照片（按时间） */
export function dayPhotos(date: string): DayPhoto[] {
  const rows = db().prepare('SELECT id,date,logged_at,kind,note FROM day_photos WHERE user_id = ? AND date = ? ORDER BY logged_at, id')
    .all('local', date) as { id: number; date: string; logged_at: string; kind: PhotoKind; note: string | null }[];
  return rows.map(toPhoto);
}

/** 这张体态照片之前最近的一张，对比用 */
export function previousBodyPhoto(before: string): DayPhoto | null {
  const row = db().prepare(`SELECT id,date,logged_at,kind,note FROM day_photos WHERE user_id = ? AND kind = 'body' AND logged_at < ? ORDER BY logged_at DESC, id DESC LIMIT 1`)
    .get('local', before) as { id: number; date: string; logged_at: string; kind: PhotoKind; note: string | null } | undefined;
  return row ? toPhoto(row) : null;
}

/** 一段日期里每天的照片：张数和第一张（月历格子里放缩略图） */
export function photoDays(start: string, end: string): Record<string, { count: number; id: number; at: string }> {
  const rows = db().prepare(`SELECT date, COUNT(*) AS n, MIN(logged_at) AS at FROM day_photos WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date`)
    .all('local', start, end) as { date: string; n: number; at: string }[];
  const first = db().prepare('SELECT id FROM day_photos WHERE user_id = ? AND date = ? AND logged_at = ? LIMIT 1');
  return Object.fromEntries(rows.map((r) => [r.date, { count: r.n, at: r.at, id: (first.get('local', r.date, r.at) as { id: number }).id }]));
}
