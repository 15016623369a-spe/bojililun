import Link from 'next/link';
import JournalShell from '@/components/JournalShell';
import WorkoutTimeline from '@/components/WorkoutTimeline';
import { weekdayOf } from '@/components/ui/BigDate';
import { liveTraining, daySessions, sessionTotals, exercisePerformance, getPlan, getSessionSets, sessionPlan, todayStr } from '@/lib/core/workout';
import { getDb } from '@/lib/db';
import { computeOverloadMap } from '@/lib/progressive-overload';
import { journalForDate } from '@/lib/core/journal';
import { hasRecordedData } from '@/lib/journal';
import { getExercise } from '@/lib/exercise';
import { imageUrl } from '@/lib/exercise-label';
import { sculptureMediaUrls } from '@/lib/exercise-anim';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata = { title: '今日训练 · FitCheck' };

export default function TrainPage() {
  const today = todayStr();
  const activeSession = liveTraining()?.session ?? null;
  const plan = activeSession ? sessionPlan(activeSession) : getPlan(today);
  const activeSets = activeSession ? getSessionSets(activeSession.id) : [];
  const details = daySessions(today);

  const quickEntries = journalForDate(today).filter((entry) => entry.quickId !== undefined);
  const quickWorkouts = quickEntries.filter((entry) => entry.kind === 'training');
  const listedQuickWorkouts = details.length > 0
    ? quickWorkouts.filter((entry) => (entry.payload?.exercises ?? []).some(hasRecordedData))
    : quickWorkouts;

  const exIds = [...new Set([...plan.map((p) => p.exercise_id), ...activeSets.map((s) => s.exercise_id)])];
  const demonstrations = Object.fromEntries(exIds.map((exerciseId) => {
    const exercise = getExercise(exerciseId);
    return [exerciseId, {
      image: exercise?.image ? imageUrl(exercise.image) : undefined,
      hasAnimation: Boolean(exercise?.gif_url),
      ...sculptureMediaUrls(exerciseId),
    }];
  }));

  const planned = new Set(exIds);
  const priorBest = Object.fromEntries(
    exercisePerformance('0000-01-01', today)
      .filter((exercise) => planned.has(exercise.id))
      .map((exercise) => [
        exercise.id,
        Math.max(0, ...exercise.sessions.filter((s) => s.id !== activeSession?.id && s.pr).map((s) => s.pr!.value)),
      ]),
  );

  const overloadMap = computeOverloadMap(getDb(), today, plan);
  const totals = sessionTotals(details);
  const daySummary = {
    sets: totals.sets,
    volume: totals.volume,
    durationMin: totals.durationMin,
    liftSec: details.reduce((sum, d) => sum + d.sets.reduce((n, s) => n + (s.duration_sec || 0), 0), 0),
  };

  return (
    <JournalShell
      active="plan"
      title="今日训练"
      today={today}
      className="is-train is-standalone"
      hideNav
      headBack={{ href: '/body', label: '回到训练首页' }}
      headerAction={
        <div className="journal-head-actions">
          <time className="journal-head-label train-head-date" dateTime={today}>
            {today.slice(5).replace('-', '.')} {weekdayOf(today)}
          </time>
          <Link className="journal-head-circle" href="/body" prefetch={true} aria-label="按部位挑动作">
            {/* 实心人形，照 SF Symbols 的 figure.arms.open：圆头、张开的手臂、收腰的躯干 */}
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="4.2" r="2.35" />
              <path d="M4.6 8.35a1.2 1.2 0 0 1 1.42-.94l3.86.8c.7.14 1.4.21 2.12.21s1.42-.07 2.12-.21l3.86-.8a1.2 1.2 0 1 1 .48 2.35l-3.3.68v3.55l1.18 6.9a1.25 1.25 0 0 1-2.46.43l-1.1-5.98h-1.56l-1.1 5.98a1.25 1.25 0 0 1-2.46-.43l1.18-6.9V10.3l-3.3-.68a1.2 1.2 0 0 1-.94-1.27Z" />
            </svg>
          </Link>
        </div>
      }
      hero={<></>}
    >
      <WorkoutTimeline
        key={`${today}:${activeSession?.id ?? 0}`}
        today={today}
        initialPlan={plan}
        initialSession={activeSession ? { id: activeSession.id, startedAt: activeSession.started_at, date: activeSession.date } : null}
        initialSets={activeSets}
        demonstrations={demonstrations}
        priorBest={priorBest}
        overloadMap={overloadMap}
        daySummary={daySummary}
        loggedPlanIds={[...new Set(details.flatMap((d) => d.sets.map((x) => x.plan_item_id)).filter((id): id is number => id != null))]}
        quickRows={listedQuickWorkouts.map((entry) => ({
          key: String(entry.id),
          href: `/history/${today}`,
          title: '语音、文字记的训练',
          sub: (entry.payload?.exercises ?? []).map((exercise) => exercise.name).join('、') || entry.payload?.summary || entry.title,
        }))}
      />
    </JournalShell>
  );
}
