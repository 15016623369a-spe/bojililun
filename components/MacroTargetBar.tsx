'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { resolveProfileMacros, type Sex } from '@/lib/nutrition';
import GlassSheet, { type SheetOrigin } from './ui/GlassSheet';
import NutritionTargetEditor, { type NutritionProfileSeed } from './NutritionTargetEditor';

export interface ConsumedMacros {
  kcal: number;
  carb: number;
  protein: number;
  fat: number;
}

const haptic = (ms = 6) => { try { navigator.vibrate?.(ms); } catch { /* ignore */ } };

export default function MacroTargetBar({
  consumed,
  profile,
  fallbackSex,
  fallbackWeight,
  past,
}: {
  consumed: ConsumedMacros;
  profile: NutritionProfileSeed | null;
  fallbackSex?: Sex;
  fallbackWeight?: number;
  past?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const origin = useRef<SheetOrigin | null>(null);

  const resolved = profile?.target_kcal && profile?.target_protein
    ? resolveProfileMacros({
        goal: profile.goal,
        target_kcal: profile.target_kcal,
        target_protein: profile.target_protein,
        target_carb: profile.target_carb,
        target_fat: profile.target_fat,
        custom_macros: profile.custom_macros,
      })
    : null;

  function openEditor(el: HTMLElement, keyboard: boolean) {
    if (open) return;
    haptic(8);
    origin.current = { el, rect: el.getBoundingClientRect(), keyboard };
    history.pushState({ macroSheet: '1' }, '');
    setOpen(true);
  }

  const kcalNow = Math.round(consumed.kcal);
  const kcalDiff = resolved ? resolved.kcal - kcalNow : 0;
  const badgeText = !resolved
    ? '设置目标 ›'
    : `${resolved.goalLabel}期${resolved.custom ? ' · 自定义' : ''} ›`;

  const bars = resolved ? [
    { key: 'carb', label: '碳水', now: Math.round(consumed.carb), target: resolved.carb, cls: 'carb' },
    { key: 'protein', label: '蛋白', now: Math.round(consumed.protein), target: resolved.protein, cls: 'protein' },
    { key: 'fat', label: '脂肪', now: Math.round(consumed.fat), target: resolved.fat, cls: 'fat' },
  ] : [];

  return (
    <>
      <section
        className={`macro-bar-card${open ? ' is-lifted' : ''}`}
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label="每日热量与碳蛋脂目标，点击切换增肌减脂或手动调整"
        onClick={(e) => openEditor(e.currentTarget, e.detail === 0)}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            openEditor(e.currentTarget, true);
          }
        }}
      >
        {!resolved ? (
          <div className="macro-bar-empty">
            <div>
              <strong>开启碳蛋脂目标追踪</strong>
              <p>按增肌 / 减脂自动推算每日碳水、蛋白与脂肪，也可自己微调</p>
            </div>
            <span className="macro-phase-pill">{badgeText}</span>
          </div>
        ) : (
          <>
            <div className="macro-bar-head">
              <div className="macro-bar-kcal">
                <b>{kcalNow.toLocaleString('zh-CN')}</b>
                <span>/ {resolved.kcal.toLocaleString('zh-CN')} 千卡</span>
                <em className={kcalDiff < -80 ? 'over' : ''}>
                  {kcalDiff > 40 ? `还差 ${kcalDiff.toLocaleString('zh-CN')}` : kcalDiff < -40 ? `超 ${Math.abs(kcalDiff).toLocaleString('zh-CN')}` : (past ? '已达标' : '今日达标')}
                </em>
              </div>
              <span className="macro-phase-pill">{badgeText}</span>
            </div>
            <div className="macro-bar-grid">
              {bars.map((b) => {
                const pct = b.target > 0 ? Math.min(100, Math.round((b.now / b.target) * 100)) : 0;
                const over = b.target > 0 && b.now > b.target * 1.1;
                return (
                  <div key={b.key} className="macro-bar-col">
                    <div className="macro-bar-meta">
                      <span className="macro-bar-name">{b.label}</span>
                      <span className="macro-bar-val"><b>{b.now}</b>/{b.target}g</span>
                    </div>
                    <div className="macro-track">
                      <i className={`macro-fill ${b.cls}${over ? ' is-over' : ''}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {open && (
        <GlassSheet
          title="每日碳蛋脂目标"
          kicker={resolved ? `${resolved.goalLabel}期 · 自动计算或手动调节` : '营养目标设置'}
          origin={origin}
          historyKey="macroSheet"
          parts=".journal-shell > .journal-head, .journal-shell > .journal-content > :not(.ledger-dock-scope)"
          onClosed={() => setOpen(false)}
        >
          <NutritionTargetEditor
            initial={profile}
            fallbackSex={fallbackSex}
            fallbackWeight={fallbackWeight}
            onSaved={() => {
              if (history.state?.macroSheet !== undefined) history.replaceState(null, '');
              setOpen(false);
              router.refresh();
            }}
          />
        </GlassSheet>
      )}
    </>
  );
}
