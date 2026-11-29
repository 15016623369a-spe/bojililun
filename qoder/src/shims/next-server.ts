import { setBrowserCookie } from './next-headers';

export class NextResponse extends Response {
  readonly cookies = {
    set(name: string, value: string, opts?: { path?: string; maxAge?: number; sameSite?: string }) {
      setBrowserCookie(name, value, opts);
    },
    delete(name: string) {
      setBrowserCookie(name, '', { path: '/', maxAge: 0 });
    },
  };

  static override json(data: unknown, init?: ResponseInit): NextResponse {
    const headers = new Headers(init?.headers);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json; charset=utf-8');
    return new NextResponse(JSON.stringify(data), { ...init, headers });
  }
}
