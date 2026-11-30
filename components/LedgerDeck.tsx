'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Card } from '@/lib/export';
import type { CardPick } from '@/lib/ledger';
import LedgerCards from './fc/LedgerCards';
import GlassSheet, { type SheetOrigin } from './ui/GlassSheet';
import { calcMealTotals, formatWorkoutSummary } from '@/lib/calculations';
import Icon, { type IconName } from './ui/Icon';
import CountUp from './ui/CountUp';
import PhotoViewer, { type ViewerPhoto } from './PhotoViewer';
import { useRouter } from 'next/navigation';

/** 卡片上要显示的内容由服务端按手账数据算好传进来（时间按 APP_TZ），这里只负责排版和交互。 */
export type DeckItem = {
  key: string;
  /** 手账卡 id；体重记录没有，不能编辑 */
  cardId?: number;
  kind: 'workout' | 'meal' | 'plan_draft' | 'body_metrics' | 'photo';
  time: string;
  minutes: number;
  title: string;
  metric?: { value: string; unit: string; approx?: boolean; pending?: boolean };
  sub: string;
  pending: boolean;
  /** 角标文字；不给时饮食写「可校正」、其他写「待补」 */
  pendingText?: string;
  /** 右边的数据脊：训练一组一格；饮食按蛋白、碳水、脂肪的热量占比分三段 */
  spine?: { tone: 'sets' | 'macro'; parts: number[] };
  /** 训练卡底色的浓淡（0–1）：容量、运动消耗，口径同回顾 */
  glow?: { volume: number; burn: number };
  /** 照片：饮食卡的原图，或者体态 / 训练照片 */
  photo?: string;
  photoId?: number;
  photoKind?: 'body' | 'training';
  date?: string;
  weight?: number | null;
  compare?: ViewerPhoto['compare'];
};

const KIND: Record<DeckItem['kind'], { label: string; icon: IconName }> = {
  workout: { label: '训练', icon: 'dumbbell' },
  meal: { label: '饮食', icon: 'bowl' },
  plan_draft: { label: '计划草稿', icon: 'note' },
  body_metrics: { label: '体重', icon: 'chart' },
  photo: { label: '照片', icon: 'note' },
};
const KIND_CLASS: Record<DeckItem['kind'], string> = { workout: 'training', meal: 'meal', plan_draft: 'note', body_metrics: 'weight', photo: 'photo' };
const haptic = (ms = 5) => { try { navigator.vibrate?.(ms); } catch { /* iOS 网页无振动 */ } };
const fmt = (n: number) => Math.round(n).toLocaleString('zh-CN');
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = 'linear(0, 0.006 1.1%, 0.024 2.2%, 0.094 4.5%, 0.393 11.5%, 0.615 17.4%, 0.77 23.1%, 0.878 29%, 0.947 35.3%, 0.988 42.2%, 1.008 50%, 1.015 59.3%, 1.013 71.3%, 1)';
const turn = (deg: number) => `perspective(900px) rotateY(${deg}deg)`;
/** 背面最多列几行，多出来的写「还有 n 样 / 个动作」：饮食一行一样，训练一个动作占两行（名字 + 组次） */
const BACK_ROWS = { meal: 2, workout: 2 } as const;

/** 合计一项：数字、单位，可带前缀（「蛋白」） */
type FootPart = { pre?: string; v: string; u: string };

/** 卡片背面的几行和底下一行合计（11 月 25 日：点卡片翻到背面看明细） */
function backOf(item: DeckItem, card: Card | undefined): { rows: { name: string; value: string }[]; more: string; stack: boolean; max: number; foot: FootPart[] } {
  if (card?.entry_type === 'meal') {
    const totals = calcMealTotals(card.items);
    return {
      rows: card.items.map((i) => ({ name: [i.food_name, i.portion_text].filter(Boolean).join(' '), value: i.kcal === null ? '—' : `≈${fmt(i.kcal)}` })),
      more: '样', stack: false, max: BACK_ROWS.meal,
      foot: [
        totals.kcal !== null ? { v: `${totals.hasEstimates ? '≈' : ''}${fmt(totals.hasEstimates ? Math.round(totals.kcal / 10) * 10 : totals.kcal)}`, u: '千卡' } : null,
        totals.protein_g !== null ? { pre: '蛋白', v: fmt(totals.protein_g), u: 'g' } : null,
      ].filter((x): x is FootPart => Boolean(x)),
    };
  }
  if (card?.entry_type === 'workout') {
    const sets = card.exercises.flatMap((m) => m.sets);
    const volume = sets.reduce((sum, s) => sum + (s.weight_kg ?? 0) * (s.reps ?? 0), 0);
    return {
      // 正方形里放不下逐组明细：一行一个动作，右边只写组数；逐组重量次数在「编辑」抽屉里看
      rows: card.exercises.map((m) => ({ name: m.exercise_name, value: m.sets.length ? `${m.sets.length} 组` : '待补' })),
      more: '个动作', stack: false, max: BACK_ROWS.workout,
      foot: [
        sets.length ? { v: String(sets.length), u: '组' } : null,
        volume ? { v: fmt(volume), u: 'kg' } : null,
      ].filter((x): x is FootPart => Boolean(x)),
    };
  }
  return { rows: [{ name: item.title, value: '' }], more: '', stack: false, max: 1, foot: [] };
}

/**
 * 记录页的一天（手账数据）：卡片按时间往下排成两列，和回顾的小块同尺寸、同圆角。
 * 点一张卡它就翻到背面，列出吃了什么 / 练了什么和合计；再点一下翻回来（11 月 25 日用户要求，不再横向滑动、不常驻明细）。
 * 翻面不靠 3D 背面隐藏（卡片有毛玻璃 backdrop-filter 时浏览器会把 3D 压平，背面看到的是镜像的正面）：
 * 先转到侧面 90°，在看不见的那一刻换成另一面的内容，再从 -90° 转回正对，所以字永远是正的。
 * 背面的「编辑」打开回顾那种毛玻璃抽屉（GlassSheet），里面是 main 原有的卡片编辑（快选、备注、份量重算、移除）。
 * 从别处带 ?card= 进来时直接翻开那张卡。
 */
export default function LedgerDeck({ items, cards, picks, past = false, selectedCard }: {
  /** 回看过去某天：空状态不提示录入 */
  past?: boolean;
  items: DeckItem[];
  cards: Card[];
  picks: Record<number, CardPick | null>;
  selectedCard?: number;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [flipped, setFlipped] = useState<string | null>(() => items.find((item) => selectedCard !== undefined && item.cardId === selectedCard)?.key ?? null);
  const [editing, setEditing] = useState<string | null>(null);
  const turning = useRef(false);
  const router = useRouter();
  // 刚移除的照片先从页面上拿掉，不等服务端刷新回来
  const [removedPhotos, setRemovedPhotos] = useState<ReadonlySet<string>>(new Set());
  // 这一天所有照片（体态、训练、带图的饮食），点开后左右滑着看
  const viewerPhotos: ViewerPhoto[] = items.filter((item) => item.photo && !removedPhotos.has(item.key)).map((item) => ({
    key: item.key, src: item.photo!, time: item.time, date: item.date, note: item.sub || undefined, weight: item.weight,
    photoId: item.photoId, compare: item.compare,
    ...(item.kind === 'photo'
      ? { label: item.title, tone: item.photoKind ?? 'training' }
      : { label: '饮食', tone: 'meal' as const, title: item.title, note: undefined }),
  }));
  const [viewing, setViewing] = useState<number | null>(null);
  const openPhoto = (key: string) => { haptic(6); setViewing(Math.max(0, viewerPhotos.findIndex((p) => p.key === key))); };
  // 进页面时已经在的卡；之后才出现的就是刚记下的，弹进来、读数从 0 数上去
  const initial = useRef<Set<string> | null>(null);
  if (initial.current === null) initial.current = new Set(items.map((item) => item.key));
  const isFresh = (key: string) => !initial.current!.has(key);
  const origin = useRef<SheetOrigin | null>(null);
  const pick = editing ? items.find((item) => item.key === editing) : undefined;
  const card = pick?.cardId !== undefined ? cards.find((c) => c.id === pick.cardId) : undefined;

  // 带 ?card= 进来（回顾里点某一餐）：把那张卡滚到眼前，已经是翻开的
  useEffect(() => {
    if (!flipped) return;
    grid.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(flipped)}"]`)?.scrollIntoView({ block: 'center' });
    // 只在进页面时对一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 编辑抽屉开着时那张卡被移除了（例如在抽屉里删掉）：直接收起
  useEffect(() => {
    if (!editing || pick) return;
    if (history.state?.recordSheet !== undefined) history.replaceState(null, '');
    setEditing(null);
  }, [editing, pick]);

  function flip(key: string) {
    haptic(6);
    const next = flipped === key ? null : key;
    // 这次要转的卡：点的这张，和原来翻开的那张（点别的卡时它翻回去）
    const els = [...new Set([flipped, key].filter((k): k is string => Boolean(k)))]
      .map((k) => grid.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`))
      .filter((el): el is HTMLElement => Boolean(el));
    if (turning.current) return;
    if (reduced() || !els.length || typeof els[0].animate !== 'function') { setFlipped(next); return; }
    turning.current = true;
    const out = els.map((el) => el.animate([{ transform: turn(0) }, { transform: turn(90) }], { duration: 150, easing: 'cubic-bezier(.5, 0, 1, 1)', fill: 'forwards' }));
    void Promise.all(out.map((a) => a.finished)).then(() => {
      // 侧面朝外、看不见的这一刻换内容，再转回来
      flushSync(() => setFlipped(next));
      out.forEach((a) => a.cancel());
      els.forEach((el) => el.animate([{ transform: turn(-90) }, { transform: turn(0) }], { duration: 460, easing: SPRING }));
      turning.current = false;
    }).catch(() => { turning.current = false; setFlipped(next); });
  }

  // 按住卡片：朝手指的方向微微倾斜、缩一点；松手弹回（transform 在正反面上，翻面动画转的是卡片本身，互不打架）
  function press(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const el = event.currentTarget;
    const r = el.getBoundingClientRect();
    const x = (event.clientX - r.left) / r.width - 0.5;
    const y = (event.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--tilt-x', `${(-y * 7).toFixed(2)}deg`);
    el.style.setProperty('--tilt-y', `${(x * 7).toFixed(2)}deg`);
    el.dataset.pressed = '';
  }
  function release(event: React.PointerEvent<HTMLElement>) {
    const el = event.currentTarget;
    delete el.dataset.pressed;
    el.style.removeProperty('--tilt-x');
    el.style.removeProperty('--tilt-y');
  }

  function edit(item: DeckItem, el: HTMLElement | null, keyboard: boolean) {
    if (!el || editing) return;
    haptic(8);
    origin.current = { el, rect: el.getBoundingClientRect(), keyboard };
    history.pushState({ recordSheet: item.key }, '');
    setEditing(item.key);
  }

  return <section className="day-deck ledger-deck" aria-label={past ? '这天的记录' : '今天的记录'}>
    <div className="deck deck-grid" ref={grid}>
      {items.length === 0 && <div className="deck-card empty">
        <span className="deck-kind"><Icon name="note" size={17} />这一天</span>
        <strong>这天没有记录</strong>
        <small>点左上角「月历」可查看其他日期。</small>
      </div>}
      {items.map((item) => {
        const c = item.cardId !== undefined ? cards.find((x) => x.id === item.cardId) : undefined;
        const back = backOf(item, c);
        const isFlipped = flipped === item.key;
        const fresh = isFresh(item.key);
        if (removedPhotos.has(item.key)) return null;
        // 体态、训练照片：整块是照片，左上一枚毛玻璃小签，点开看大图
        if (item.kind === 'photo') return <article key={item.key} data-key={item.key} className="deck-card photo" data-tone={item.photoKind}
          data-fresh={fresh || undefined} onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}>
          <button type="button" className="deck-face deck-photo" onClick={() => openPhoto(item.key)} aria-label={`${item.title}照片 ${item.time}，点开看大图`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.photo} alt="" loading="lazy" draggable={false} />
            <span className="deck-photo-tag"><i className="deck-dot" aria-hidden="true" />{item.title}<time>{item.time}</time></span>
            {/* 有上一张体态照片可对比：右上角一枚小图标（两格并排） */}
            {item.compare && <span className="deck-photo-cmp" aria-label="可以和上一张对比">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="7.5" height="14" rx="2" /><rect x="13.5" y="5" width="7.5" height="14" rx="2" /></svg>
            </span>}
            {item.sub && <span className="deck-photo-note">{item.sub}</span>}
          </button>
        </article>;
        return <article key={item.key} data-key={item.key} className={`deck-card ${KIND_CLASS[item.kind]}`}
          data-flipped={isFlipped || undefined} data-lifted={editing === item.key || undefined} data-fresh={fresh || undefined}
          style={item.glow ? { '--gv': item.glow.volume.toFixed(3), '--gb': item.glow.burn.toFixed(3) } as React.CSSProperties : undefined}
          onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}>
          {item.spine && item.spine.parts.length > 0 && <span className="deck-spine" data-tone={item.spine.tone} aria-hidden="true">
            {item.spine.parts.map((part, i) => <i key={i} style={{ flexGrow: Math.max(part, 0.0001), '--i': i } as React.CSSProperties} />)}
          </span>}
          {/* 正面：顶栏类别+时间、标题、核心指标与营养/组数摘要（紧凑无空洞） */}
          {!isFlipped && <button type="button" className={`deck-card-body deck-face${item.photo ? ' has-photo' : ''}`} aria-expanded={false} onClick={() => flip(item.key)}>
            {/* 带照片的饮食卡：照片做底，下半部分压一层磨砂玻璃放读数 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {item.photo && <img className="deck-photo-bg" src={item.photo} alt="" loading="lazy" draggable={false} />}
            <span className="deck-kind">
              <span className="deck-kind-label"><i className="deck-dot" aria-hidden="true" />{KIND[item.kind].label}</span>
              {item.pending
                ? <em className="deck-pending">{item.pendingText ?? (item.kind === 'meal' ? '可校正' : '待补')}</em>
                : <time className="deck-time">{item.time}</time>}
            </span>
            <strong>{item.title}</strong>
            {item.metric ? (
              <b className={`big-num deck-metric${item.metric.pending ? ' is-pending' : ''}`}>
                {item.metric.approx && <span className="deck-approx">≈</span>}
                <CountUp value={item.metric.value} run={fresh} />
                <span className="deck-unit">{item.metric.unit}</span>
              </b>
            ) : (
              <b className="big-num deck-metric is-time">{item.time}</b>
            )}
            {item.sub && <small>{item.pending ? `${item.time} · ${item.sub}` : item.sub}</small>}
          </button>}
          {/* 背面：明细几行 + 合计；点空白处翻回去，「编辑」打开抽屉 */}
          {isFlipped && <div className="deck-face deck-back" role="button" tabIndex={0} aria-expanded
            onClick={() => flip(item.key)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(item.key); } }}>
            <div className="deck-back-head">
              <span className="deck-back-kind"><i className="deck-dot" aria-hidden="true" /><time>{item.time}</time></span>
              {item.photo && <button type="button" className="deck-back-edit is-photo" aria-label="看照片"
                onClick={(e) => { e.stopPropagation(); openPhoto(item.key); }}>照片</button>}
              {c && <button type="button" className="deck-back-edit"
                onClick={(e) => { e.stopPropagation(); edit(item, e.currentTarget.closest<HTMLElement>('.deck-card'), e.detail === 0); }}>编辑</button>}
            </div>
            {item.kind === 'body_metrics'
              ? <b className="deck-back-big">{item.metric?.value ?? item.title}<small>{item.metric?.unit ?? 'kg'}</small></b>
              : <ul className={`deck-back-rows${back.stack ? ' stack' : ''}`}>
                {back.rows.slice(0, back.max).map((row, i) => <li key={i}><span>{row.name}</span>{row.value && <b>{row.value}</b>}</li>)}
                {back.rows.length > back.max && <li className="more"><span>还有 {back.rows.length - back.max} {back.more}</span></li>}
              </ul>}
            {/* 合计：细线下一排粗体数字，单位小一号 */}
            {back.foot.length > 0 && <p className="deck-back-total">{back.foot.map((part, i) => <span key={i}>
              {part.pre && <i>{part.pre}</i>}<b>{part.v}</b><small>{part.u}</small>
            </span>)}</p>}
            {item.kind !== 'workout' && item.kind !== 'meal' && item.sub && <p className="deck-back-note">{item.sub}</p>}
          </div>}
        </article>;
      })}
    </div>

    {viewing !== null && viewerPhotos.length > 0 && <PhotoViewer photos={viewerPhotos} start={viewing}
      onClose={() => setViewing(null)} onDeleted={(key) => {
        setRemovedPhotos((cur) => new Set(cur).add(key));
        router.refresh();
      }} />}

    {pick && <GlassSheet key={pick.key} origin={origin} historyKey="recordSheet"
      title={pick.title} kicker={`${KIND[pick.kind].label} · ${pick.time}`}
      parts=".journal-shell > .journal-head, .journal-shell > .journal-content > :not(.ledger-dock-scope)"
      onClosed={() => setEditing(null)}>
      <div className="fc ledger-detail rw-rise" style={{ '--i': 1 } as React.CSSProperties}>
        {card?.entry_type === 'workout' && card.exercises.length > 0 && <ol className="ledger-moves">
          {card.exercises.map((m, i) => {
            const volume = m.sets.reduce((sum, set) => sum + (set.weight_kg ?? 0) * (set.reps ?? 0), 0);
            return <li key={i}>
              <b>{m.exercise_name}</b>
              <span>{m.sets.length ? formatWorkoutSummary(m.sets) : '组数待补'}</span>
              {volume > 0 && <small>{fmt(volume)}<i>kg</i></small>}
            </li>;
          })}
        </ol>}
        {card && <LedgerCards cards={[card]} picks={{ [card.id]: picks[card.id] ?? null }} />}
      </div>
    </GlassSheet>}
  </section>;
}
