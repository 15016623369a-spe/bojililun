import type { Metadata } from 'next';
import JournalShell from '@/components/JournalShell';
import LedgerDeck, { type DeckItem } from '@/components/LedgerDeck';
import LogScreen from '@/components/fc/LogScreen';
import RecordHeadButtons from '@/components/fc/RecordHeadButtons';
import CoachPreview from '@/components/fc/CoachPreview';
import MacroTargetBar from '@/components/MacroTargetBar';
import BigDate, { weekdayOf } from '@/components/ui/BigDate';
import { getDb } from '@/lib/db';
import { getProfileRow } from '@/lib/core/meals';
import { getTrainingProfile } from '@/lib/core/training-profile';
import { exportJournal } from '@/lib/export';
import { trainingLog } from '@/lib/training-log';
import { readCardPick } from '@/lib/ledger';
import { calcMealTotals } from '@/lib/calculations';
import type { Card } from '@/lib/export';
import { todayStr } from '@/lib/log';
import { validDate } from '@/lib/period';
import { readBackdrop, readBackdropSettings } from '@/lib/core/backdrop';
import { cardExerciseBurn } from '@/lib/exercise-burn';
import { exerciseBurnWeight } from '@/lib/review-wall';
import { daySessions } from '@/lib/core/workout';
import { PHOTO_KINDS, dayPhotos, previousBodyPhoto } from '@/lib/core/photos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '今天 · FitCheck',
};

const TZ = process.env.APP_TZ || 'Asia/Shanghai';
const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const minutesOf = (iso: string) => {
  const [h, m] = clock.format(new Date(iso)).split(':').map(Number);
  return h * 60 + m;
};

/** 记录：数据、计算与录入沿用手账（exportJournal / LedgerCards / LogScreen），版式用新版的大号日期、时间刻度和横向卡片。 */
export default async function LogPage({ searchParams }: { searchParams: Promise<{ date?: string; card?: string }> }) {
  const sp = await searchParams;
  const now = todayStr();
  // 月历点进来的某一天：同样的版式，只读那天的手账；没有录入栏
  const past = validDate(sp.date) && sp.date < now ? sp.date : null;
  const today = past ?? now;
  const db = getDb();
  const day = exportJournal(db, 'local', today, today).days[0];
  const selectedCard = day.entries.find(card => String(card.id) === sp.card)?.id;
  const picks = Object.fromEntries(day.entries.map((c) => [c.id, readCardPick(db, 'local', c.id)]));

  // 训练卡的底色：容量和运动消耗越多，柠檬黄（容量）和杏色（消耗）两团光越浓；口径和回顾一致。
  // 用饱和曲线（到半程参考值时为 0.5），一次练得多的和少的颜色只差一点，不会花
  const sessionsToday = daySessions(today).filter((d) => d.sets.length > 0).map((d) => d.session);
  const burnWeight = exerciseBurnWeight();
  const level = (value: number, half: number) => (value > 0 ? value / (value + half) : 0);

  const photos = dayPhotos(today);

  const items: DeckItem[] = [
    ...day.entries.map((c): DeckItem => {
      if (c.entry_type === 'meal') {
        const totals = calcMealTotals(c.items);
        const unpriced = c.items.filter((i) => i.kcal === null).length;
        const macros = [
          totals.protein_g !== null ? `蛋白 ${Math.round(totals.protein_g)}g` : '',
          totals.carbs_g !== null ? `碳水 ${Math.round(totals.carbs_g)}g` : '',
          totals.fat_g !== null ? `脂肪 ${Math.round(totals.fat_g)}g` : '',
        ].filter(Boolean).join(' · ');
        const fallbackSub = c.items.length > 1 ? `共 ${c.items.length} 样食物` : (c.items[0]?.portion_text ?? '');
        return {
          key: `card-${c.id}`,
          cardId: c.id,
          kind: c.entry_type,
          time: clock.format(new Date(c.logged_at)),
          minutes: minutesOf(c.logged_at),
          title: c.summary_title,
          metric: totals.kcal !== null
            ? {
                value: (totals.hasEstimates ? Math.round(totals.kcal / 10) * 10 : Math.round(totals.kcal)).toLocaleString('zh-CN'),
                unit: '千卡',
                approx: totals.hasEstimates,
              }
            // 热量还没有（照片待补、表外的菜）：读数位置写「热量待补」，不拿时间顶上
            : { value: '热量待补', unit: '', pending: true },
          sub: macros || fallbackSub,
          photo: c.has_photo ? `/api/ledger/photo/${c.id}` : undefined,
          // 有表外的菜（热量留空）也算待补：卡片角上提示，点开「编辑」可填克数或热量
          pending: Boolean(picks[c.id]) || unpriced > 0,
          spine: totals.protein_g !== null || totals.carbs_g !== null || totals.fat_g !== null
            ? { tone: 'macro', parts: [(totals.protein_g ?? 0) * 4, (totals.carbs_g ?? 0) * 4, (totals.fat_g ?? 0) * 9] }
            : undefined,
          pendingText: !picks[c.id] && unpriced > 0 ? `${unpriced} 样待补` : undefined,
        };
      }
      if (c.entry_type === 'workout') {
        const sets = c.exercises.flatMap((m) => m.sets);
        const volume = sets.reduce((sum, s) => sum + (s.weight_kg ?? 0) * (s.reps ?? 0), 0);
        const moveNames = c.exercises.map((m) => m.exercise_name).join(' · ');
        const burn = sets.length ? cardExerciseBurn(c, sessionsToday, burnWeight) : 0;
        return {
          key: `card-${c.id}`,
          cardId: c.id,
          kind: c.entry_type,
          time: clock.format(new Date(c.logged_at)),
          minutes: minutesOf(c.logged_at),
          title: moveNames || c.summary_title,
          metric: volume > 0
            ? { value: Math.round(volume).toLocaleString('zh-CN'), unit: 'kg' }
            : sets.length > 0
              ? { value: String(sets.length), unit: '组' }
              : undefined,
          sub: [sets.length ? `${sets.length} 组` : '组数待补', burn > 0 ? `约 ${burn} 千卡` : ''].filter(Boolean).join(' · '),
          pending: Boolean(picks[c.id]),
          glow: { volume: level(volume, 2500), burn: level(burn, 150) },
        };
      }
      return {
        key: `card-${c.id}`, cardId: c.id, kind: c.entry_type, time: clock.format(new Date(c.logged_at)), minutes: minutesOf(c.logged_at),
        title: c.summary_title, sub: c.note ?? '', pending: Boolean(picks[c.id]),
      };
    }),
    ...day.body_metrics.map((m, i): DeckItem => ({
      key: `metric-${i}-${m.logged_at}`, kind: 'body_metrics', time: clock.format(new Date(m.logged_at)), minutes: minutesOf(m.logged_at),
      title: m.note || '晨重记录',
      metric: { value: String(m.weight_kg), unit: 'kg' },
      sub: '体重手账',
      pending: false,
    })),
    // 体态、训练照片：和其他记录一样按时间排成方块；体态照片带上一张，好对比
    ...photos.map((p): DeckItem => {
      const before = p.kind === 'body' ? previousBodyPhoto(p.logged_at) : null;
      return {
        key: `photo-${p.id}`, kind: 'photo', photoKind: p.kind, photoId: p.id,
        photo: `/api/photos/${p.id}?v=${encodeURIComponent(p.logged_at)}`,
        time: clock.format(new Date(p.logged_at)), minutes: minutesOf(p.logged_at), date: p.date,
        title: PHOTO_KINDS[p.kind], sub: p.note ?? '', pending: false, weight: p.weight,
        compare: before ? {
          src: `/api/photos/${before.id}?v=${encodeURIComponent(before.logged_at)}`,
          date: before.date, weight: before.weight,
          days: Math.round((Date.parse(p.date) - Date.parse(before.date)) / 86400000),
        } : null,
      };
    }),
  ].sort((a, b) => a.minutes - b.minutes);

  const meals = day.entries.filter((c) => c.entry_type === 'meal').length;
  const workouts = trainingLog(db, today, today).length;
  const intake = day.daily_summary.intake;
  const kcal = intake.kcal ?? 0;
  const nutritionProfile = getProfileRow();
  const trainProfile = getTrainingProfile();
  const backdrop = await readBackdrop();
  const backdropSettings = await readBackdropSettings();

  return (
    <JournalShell active="record" title={past ? '当天记录' : '今天'} today={now} className={`is-record is-ledger${past ? ' is-past' : ''}`} hideNav={!past} backdrop={backdrop}
      back={past ? { href: `/history/calendar?date=${past}`, label: '月历' } : undefined}
      headerAction={past ? <div className="journal-head-actions"><span className="journal-head-label">记录</span></div> : <RecordHeadButtons backdrop={backdropSettings} />}
      hero={past ? <BigDate date={today} note={[meals ? `${meals} 餐` : '', workouts ? `${workouts} 次训练` : '', photos.length ? `${photos.length} 张照片` : ''].filter(Boolean).join(' · ') || '没有记录'}>
        {kcal > 0 && <small className="hero-kcal"><b>{Math.round(kcal).toLocaleString('zh-CN')}</b> 千卡摄入</small>}
      </BigDate> : <div className="record-hero">
        {/* 今天：大标题加一行小字，不再叠一个超大日期（11 月 24 日用户觉得原版式太满） */}
        <p className="hero-word">今天</p>
        <p className="record-hero-sub">{Number(today.slice(5, 7))} 月 {Number(today.slice(8))} 日 {weekdayOf(today)}
          {items.length > 0 && <> · {meals} 餐 · {workouts} 次训练{kcal > 0 && <> · <b>{Math.round(kcal).toLocaleString('zh-CN')}</b> 千卡</>}</>}</p>
      </div>}>
      {/* 我的教练：和记录分开的入口，需要时点开 */}
      {!past && <CoachPreview entry="tile" />}
      <MacroTargetBar
        consumed={{
          kcal: intake.kcal ?? 0,
          carb: intake.carbs_g ?? 0,
          protein: intake.protein_g ?? 0,
          fat: intake.fat_g ?? 0,
        }}
        profile={nutritionProfile ? { ...nutritionProfile } : null}
        fallbackSex={trainProfile.sex === 'female' ? 'female' : 'male'}
        fallbackWeight={trainProfile.weights[0]?.weight}
        past={Boolean(past)}
      />
      <div id="record-recovery-slot" />
      <LedgerDeck key={`${today}:${selectedCard ?? ''}`} items={items} cards={day.entries} picks={picks}
        past={Boolean(past)} selectedCard={selectedCard} />
      {/* 录入面板、拍照和底部导航沿用手账的 LogScreen（打字、拍照在右上角，语音是底部导航中间的话筒）；空状态由上面的卡片承担。回看某一天时不显示录入 */}
      {!past && <div className="fc ledger-dock-scope">
        <LogScreen ledgerHasRecords empty={items.length === 0} />
      </div>}
    </JournalShell>
  );
}
