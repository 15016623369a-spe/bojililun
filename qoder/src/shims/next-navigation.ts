import { useSyncExternalStore } from 'react';

export class RedirectSignal extends Error {
  constructor(public readonly url: string) {
    super(`REDIRECT:${url}`);
  }
}

export class NotFoundSignal extends Error {
  constructor() {
    super('NOT_FOUND');
  }
}

type NavSnapshot = {
  pathname: string;
  search: string;
  rev: number;
  direction: -1 | 0 | 1;
};

const TAB_ORDER = ['/body', '/train', '/log', '/review', '/stats', '/me'];
function rankOf(pathname: string): number {
  if (pathname.startsWith('/body') || pathname.startsWith('/train') || pathname.startsWith('/exercises')) return 0;
  if (pathname === '/' || pathname.startsWith('/log') || pathname.startsWith('/chat')) return 1;
  if (pathname.startsWith('/review') || pathname.startsWith('/stats') || pathname.startsWith('/history') || pathname.startsWith('/me')) return 2;
  return -1;
}

let state: NavSnapshot = {
  pathname: typeof window !== 'undefined' ? window.location.pathname || '/' : '/',
  search: typeof window !== 'undefined' ? window.location.search : '',
  rev: 0,
  direction: 0,
};

const listeners = new Set<() => void>();
function emit() {
  for (const fn of listeners) fn();
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    const nextPath = window.location.pathname || '/';
    const prevRank = rankOf(state.pathname);
    const nextRank = rankOf(nextPath);
    state = {
      pathname: nextPath,
      search: window.location.search,
      rev: state.rev + 1,
      direction: prevRank >= 0 && nextRank >= 0 && prevRank !== nextRank ? (nextRank > prevRank ? 1 : -1) : 0,
    };
    emit();
  });
}

export function navigateTo(href: string, opts?: { replace?: boolean; scroll?: boolean }) {
  if (typeof window === 'undefined') return;
  const u = new URL(href, window.location.origin);
  const prevRank = rankOf(state.pathname);
  const nextRank = rankOf(u.pathname);
  if (opts?.replace) window.history.replaceState(null, '', u.pathname + u.search + u.hash);
  else window.history.pushState(null, '', u.pathname + u.search + u.hash);
  state = {
    pathname: u.pathname || '/',
    search: u.search,
    rev: state.rev + 1,
    direction: prevRank >= 0 && nextRank >= 0 && prevRank !== nextRank ? (nextRank > prevRank ? 1 : -1) : 0,
  };
  if (opts?.scroll !== false) window.scrollTo(0, 0);
  emit();
}

export function refreshNavigation() {
  state = { ...state, rev: state.rev + 1, direction: 0 };
  emit();
}

export function useNavigationSnapshot(): NavSnapshot {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);
}

export function usePathname(): string {
  return useNavigationSnapshot().pathname;
}

export function useSearchParams(): URLSearchParams {
  return new URLSearchParams(useNavigationSnapshot().search);
}

export function useRouter() {
  return {
    push: (href: string, opts?: { scroll?: boolean }) => navigateTo(href, { scroll: opts?.scroll }),
    replace: (href: string, opts?: { scroll?: boolean }) => navigateTo(href, { replace: true, scroll: opts?.scroll }),
    back: () => { if (typeof window !== 'undefined') window.history.back(); },
    forward: () => { if (typeof window !== 'undefined') window.history.forward(); },
    refresh: () => refreshNavigation(),
    prefetch: (_href?: string) => {},
  };
}

export function redirect(url: string): never {
  throw new RedirectSignal(url);
}

export function notFound(): never {
  throw new NotFoundSignal();
}

export { TAB_ORDER };
