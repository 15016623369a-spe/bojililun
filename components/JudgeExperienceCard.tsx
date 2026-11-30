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
        setMsg('已换成 30 天演示数据');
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
      setMsg('已导出近 30 天记录');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="me-group" aria-label="开场与演示">
      <h2 className="me-group-title">开场与演示<small>{alias ? `${alias} · ` : ''}{currentMode === 'demo' ? '演示数据' : '我的数据'}</small></h2>
      <ul className="me-rows is-group">
        <li>
          <button type="button" className="me-row" disabled={busy} onClick={() => router.push('/login')}>
            <span className="me-row-label">重看开场动画</span>
            <span className="me-row-value" />
            <span className="me-row-chev" aria-hidden="true">›</span>
          </button>
        </li>
        {hasBrowserSwitcher && (
          <>
            <li>
              <button type="button" className="me-row" disabled={busy} onClick={() => void switchTo('demo')}>
                <span className="me-row-label">换成 30 天演示数据</span>
                <span className="me-row-value">{busy ? '处理中…' : ''}</span>
                <span className="me-row-chev" aria-hidden="true">›</span>
              </button>
            </li>
            <li>
              <button type="button" className="me-row" disabled={busy} onClick={() => void switchTo('blank')}>
                <span className="me-row-label">从新用户开始</span>
                <span className="me-row-value" />
                <span className="me-row-chev" aria-hidden="true">›</span>
              </button>
            </li>
          </>
        )}
        <li>
          <button type="button" className="me-row" disabled={busy} onClick={() => void downloadBook('md')}>
            <span className="me-row-label">导出近 30 天记录</span>
            <span className="me-row-value">文本</span>
            <span className="me-row-chev" aria-hidden="true">›</span>
          </button>
        </li>
      </ul>
      {msg && <p className="me-group-msg" role="status">{msg}</p>}
    </section>
  );
}
