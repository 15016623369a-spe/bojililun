'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const DEMO_MODE_KEY = 'fc_demo_mode_v1';

type DbWindow = Window & {
  __fcSwitchDbMode?: (mode: 'demo' | 'blank') => Promise<void>;
};

export default function JudgeExperienceCard() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const hasBrowserSwitcher = typeof window !== 'undefined' && typeof (window as DbWindow).__fcSwitchDbMode === 'function';
  const currentMode = typeof localStorage !== 'undefined' && localStorage.getItem(DEMO_MODE_KEY) === 'blank' ? 'blank' : 'demo';
  const alias = typeof localStorage !== 'undefined' ? (localStorage.getItem('fc_user_alias') || '').trim() : '';

  async function switchTo(mode: 'demo' | 'blank') {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      await (window as DbWindow).__fcSwitchDbMode?.(mode);
      if (mode === 'blank') {
        router.push('/setup');
      } else {
        setMsg('已载入近 30 天真实感手账演示与今日待练计划');
        router.refresh();
      }
    } catch (e) {
      setMsg((e as Error).message || '切换失败');
    } finally {
      setBusy(false);
    }
  }

  async function downloadBook(format: 'json' | 'md') {
    setBusy(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
      const res = await fetch(`/api/ledger?start=${start}&end=${today}&format=${format}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FitCheck-${start}-${today}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg(`已导出近 30 天手账（.${format}）`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="me-card" aria-label="开场界面与数据管理" style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <b style={{ fontSize: 15 }}>开场动效与手账导出</b>
        <span style={{ fontSize: 12, opacity: 0.72 }}>
          {alias ? `${alias} · ` : ''}{currentMode === 'demo' ? '30 天演示手账' : '自定义手账'}
        </span>
      </div>
      <p style={{ margin: '6px 0 12px', fontSize: 13, opacity: 0.8, lineHeight: 1.5 }}>
        可随时重播「无限进步」男女双版本开场登录界面，或一键导出最近 30 天完整手账。
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className="ghost-pill" disabled={busy} onClick={() => router.push('/login')}>
          重看开场登录页
        </button>
        {hasBrowserSwitcher && (
          <>
            <button type="button" className="ghost-pill" disabled={busy} onClick={() => void switchTo('demo')}>
              {busy ? '处理中…' : '重置为 30 天演示数据'}
            </button>
            <button type="button" className="ghost-pill" disabled={busy} onClick={() => void switchTo('blank')}>
              体验新用户建档
            </button>
          </>
        )}
        <button type="button" className="ghost-pill" disabled={busy} onClick={() => void downloadBook('md')}>
          导出手账 Markdown
        </button>
      </div>
      {msg && <p style={{ margin: '10px 0 0', fontSize: 12, opacity: 0.85 }}>{msg}</p>}
    </section>
  );
}
