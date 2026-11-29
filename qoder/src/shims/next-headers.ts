export function syncThemeFromCookie() {
  if (typeof document === 'undefined') return;
  const dark = readCookieMap().get('fc-theme') === 'dark';
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0e0f10' : '#e2e3df');
}

function readCookieMap(): Map<string, string> {
  const map = new Map<string, string>();
  if (typeof document === 'undefined') return map;
  for (const raw of document.cookie.split(';')) {
    const idx = raw.indexOf('=');
    if (idx < 0) continue;
    const k = raw.slice(0, idx).trim();
    const v = raw.slice(idx + 1).trim();
    if (k) {
      try { map.set(k, decodeURIComponent(v)); } catch { map.set(k, v); }
    }
  }
  return map;
}

export function setBrowserCookie(name: string, value: string, opts?: { path?: string; maxAge?: number; sameSite?: string }) {
  if (typeof document === 'undefined') return;
  const parts = [`${name}=${encodeURIComponent(value)}`, `path=${opts?.path ?? '/'}`];
  if (opts?.maxAge !== undefined) parts.push(`max-age=${opts.maxAge}`);
  if (opts?.sameSite) parts.push(`samesite=${opts.sameSite}`);
  document.cookie = parts.join('; ');
  if (name === 'fc-theme') syncThemeFromCookie();
}

export async function cookies() {
  return {
    get(name: string) {
      const value = readCookieMap().get(name);
      return value === undefined ? undefined : { name, value };
    },
    set(name: string, value: string, opts?: { path?: string; maxAge?: number; sameSite?: string }) {
      setBrowserCookie(name, value, opts);
    },
    delete(name: string) {
      setBrowserCookie(name, '', { path: '/', maxAge: 0 });
    },
  };
}
