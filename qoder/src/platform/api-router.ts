import * as askRoute from '@/app/api/ask/route';
import * as backdropRoute from '@/app/api/backdrop/route';
import * as chatRoute from '@/app/api/chat/route';
import * as coachRoute from '@/app/api/coach/route';
import * as exercisePrefsRoute from '@/app/api/exercise-preferences/route';
import * as exercisesRoute from '@/app/api/exercises/route';
import * as intentRoute from '@/app/api/intent/route';
import * as journalRoute from '@/app/api/journal/route';
import * as ledgerRoute from '@/app/api/ledger/route';
import * as ledgerPhotoRoute from '@/app/api/ledger/photo/[id]/route';
import * as logRoute from '@/app/api/log/route';
import * as mealRoute from '@/app/api/meal/route';
import * as mealsRoute from '@/app/api/meals/route';
import * as memoryRoute from '@/app/api/memory/route';
import * as photosRoute from '@/app/api/photos/route';
import * as planRoute from '@/app/api/plan/route';
import * as profileRoute from '@/app/api/profile/route';
import * as recordUndoRoute from '@/app/api/record-undo/route';
import * as sessionRoute from '@/app/api/session/route';
import * as sessionSetRoute from '@/app/api/session/set/route';
import * as todayRoute from '@/app/api/today/route';
import * as trainingProfileRoute from '@/app/api/training-profile/route';
import { getExercise } from '@/lib/exercise';
import { dayPhotoImage } from '@/lib/core/photos';
import { dataUrlToBytes, getUpload } from './upload-store';

type RouteHandler = (req: Request, ctx?: unknown) => Promise<Response> | Response;
type RouteMod = {
  GET?: RouteHandler;
  POST?: RouteHandler;
  PUT?: RouteHandler;
  PATCH?: RouteHandler;
  DELETE?: RouteHandler;
  [key: string]: unknown;
};

const STATIC_ROUTES: Record<string, RouteMod> = {
  '/api/ask': askRoute,
  '/api/backdrop': backdropRoute,
  '/api/chat': chatRoute,
  '/api/coach': coachRoute,
  '/api/exercise-preferences': exercisePrefsRoute,
  '/api/exercises': exercisesRoute,
  '/api/intent': intentRoute,
  '/api/journal': journalRoute,
  '/api/ledger': ledgerRoute,
  '/api/log': logRoute,
  '/api/meal': mealRoute,
  '/api/meals': mealsRoute,
  '/api/memory': memoryRoute,
  '/api/photos': photosRoute,
  '/api/plan': planRoute,
  '/api/profile': profileRoute,
  '/api/record-undo': recordUndoRoute,
  '/api/session': sessionRoute,
  '/api/session/set': sessionSetRoute,
  '/api/today': todayRoute,
  '/api/training-profile': trainingProfileRoute,
};

let installed = false;

export function installApiRouter(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const nativeFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input instanceof URL ? input.toString() : input, init);
    const url = new URL(req.url, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) {
      return nativeFetch(input, init);
    }

    const p = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method.toUpperCase();

    if (p === '/api/offline/bootstrap') {
      return Response.json({ ok: true, exercises: [], syncedAt: new Date().toISOString() });
    }
    if (p.startsWith('/api/uploads/')) {
      const name = decodeURIComponent(p.slice('/api/uploads/'.length));
      const item = getUpload(name);
      if (!item) return new Response('not found', { status: 404 });
      return new Response(item.bytes as unknown as BodyInit, { headers: { 'Content-Type': item.mime } });
    }
    if (p.startsWith('/api/ledger/photo/')) {
      const id = decodeURIComponent(p.slice('/api/ledger/photo/'.length));
      return ledgerPhotoRoute.GET(req, { params: Promise.resolve({ id }) });
    }
    if (p.startsWith('/api/photos/')) {
      // 体态 / 训练照片：服务端版用 Buffer 解码，浏览器里换成 dataUrlToBytes
      const id = Number(decodeURIComponent(p.slice('/api/photos/'.length)));
      const image = Number.isSafeInteger(id) && id > 0 ? dayPhotoImage(id) : null;
      const parsed = image ? dataUrlToBytes(image) : null;
      if (!parsed) return new Response(null, { status: 404 });
      return new Response(parsed.bytes as unknown as BodyInit, { headers: { 'Content-Type': parsed.mime, 'Cache-Control': 'private, no-store' } });
    }
    if (p.startsWith('/api/gif/')) {
      const id = decodeURIComponent(p.slice('/api/gif/'.length));
      const ex = getExercise(id);
      if (!ex?.gif_url) return new Response('not found', { status: 404 });
      return nativeFetch(`https://raw.githubusercontent.com/hasaneyldrm/exercises-dataset/main/${ex.gif_url}`);
    }

    const mod = STATIC_ROUTES[p];
    const handler = typeof mod?.[method] === 'function' ? (mod[method] as RouteHandler) : undefined;
    if (!handler) return Response.json({ error: `Not found: ${method} ${p}` }, { status: 404 });
    try {
      return await handler(req);
    } catch (e) {
      return Response.json({ error: (e as Error)?.message ?? '请求处理失败' }, { status: 500 });
    }
  };
}
