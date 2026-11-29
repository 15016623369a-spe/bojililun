import React, { useEffect, useState } from 'react';
import RootPage from '@/app/page';
import BodyPage from '@/app/body/page';
import TrainPage from '@/app/train/page';
import TrainSessionPage from '@/app/train/[id]/page';
import SupplementalWorkoutPage from '@/app/train/extra/page';
import LogPage from '@/app/log/page';
import TrainingDetailPage from '@/app/log/[kind]/[id]/page';
import ReviewPage from '@/app/review/page';
import StatsPage from '@/app/stats/page';
import HistoryPage from '@/app/history/page';
import CalendarPage from '@/app/history/calendar/page';
import DayPage from '@/app/history/[date]/page';
import ExercisesPage from '@/app/exercises/page';
import ExerciseDetailPage from '@/app/exercises/[id]/page';
import MePage from '@/app/me/page';
import ExercisePreferencesPage from '@/app/me/exercises/page';
import SetupPage from '@/app/setup/page';
import ChatPage from '@/app/chat/page';
import AtlasPage from '@/app/atlas/page';
import LoginPage from '@/app/login/page';
import { navigateTo, NotFoundSignal, RedirectSignal, useNavigationSnapshot } from './shims/next-navigation';

function searchObject(search: string): Record<string, string> {
  const out: Record<string, string> = {};
  const sp = new URLSearchParams(search);
  for (const [k, v] of sp.entries()) out[k] = v;
  return out;
}

async function resolveRouteView(pathname: string, search: string): Promise<React.ReactNode> {
  const p = pathname.replace(/\/+$/, '') || '/';
  const sp = Promise.resolve(searchObject(search));

  if (p === '/login') return <LoginPage />;
  if (p === '/') {
    let introDone = false;
    try { introDone = sessionStorage.getItem('fc_intro_done') === '1'; } catch {}
    if (!introDone) return <LoginPage />;
    RootPage();
    return null;
  }
  if (p === '/body') return await BodyPage({ searchParams: sp });
  if (p === '/train') return TrainPage();
  if (p === '/train/extra') return await SupplementalWorkoutPage();
  if (p.startsWith('/train/')) {
    const id = decodeURIComponent(p.slice('/train/'.length));
    return await TrainSessionPage({ params: Promise.resolve({ id }), searchParams: sp });
  }
  if (p === '/log') return await LogPage({ searchParams: sp });
  if (/^\/log\/[^/]+\/[^/]+$/.test(p)) {
    const [, , kind, id] = p.split('/');
    return await TrainingDetailPage({ params: Promise.resolve({ kind: decodeURIComponent(kind), id: decodeURIComponent(id) }) });
  }
  if (p === '/review') return await ReviewPage({ searchParams: sp });
  if (p === '/stats') return await StatsPage({ searchParams: sp });
  if (p === '/history') { await HistoryPage({ searchParams: sp }); return null; }
  if (p === '/history/calendar') return await CalendarPage({ searchParams: sp });
  if (p.startsWith('/history/')) {
    const date = decodeURIComponent(p.slice('/history/'.length));
    return await DayPage({ params: Promise.resolve({ date }), searchParams: sp });
  }
  if (p === '/exercises') return await ExercisesPage({ searchParams: sp });
  if (p.startsWith('/exercises/')) {
    const id = decodeURIComponent(p.slice('/exercises/'.length));
    return await ExerciseDetailPage({ params: Promise.resolve({ id }), searchParams: sp });
  }
  if (p === '/me') return await MePage();
  if (p === '/me/exercises') return <ExercisePreferencesPage />;
  if (p === '/setup') return <SetupPage />;
  if (p === '/chat') return <ChatPage />;
  if (p === '/atlas') { await AtlasPage({ searchParams: sp }); return null; }
  return await LogPage({ searchParams: sp });
}

export default function App() {
  const nav = useNavigationSnapshot();
  const [view, setView] = useState<React.ReactNode>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const nextView = await resolveRouteView(nav.pathname, nav.search);
        if (!cancelled) setView(nextView);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof RedirectSignal) {
          navigateTo(err.url, { replace: true });
          return;
        }
        if (err instanceof NotFoundSignal) {
          navigateTo('/log', { replace: true });
          return;
        }
        console.error('[App route error]', err);
      }
    })();
    return () => { cancelled = true; };
  }, [nav.pathname, nav.search, nav.rev]);

  return <div data-route-dir={nav.direction || undefined}>{view}</div>;
}
