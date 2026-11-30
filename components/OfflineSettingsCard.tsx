'use client';

import { useEffect, useRef, useState } from 'react';
import { flushOfflineOutbox, syncOfflineBootstrap } from '@/lib/offline-api';
import {
  exportOfflineBackupJson,
  importOfflineBackupJson,
  readOfflineExercises,
  readOfflineSnapshot,
  readOutbox,
} from '@/lib/offline-store';

/** 「我的」页里的离线模式与数据备份卡片：一键更新离线包、下载信任证书、导出/恢复备份 */
export default function OfflineSettingsCard() {
  const [swReady, setSwReady] = useState(false);
  const [exCount, setExCount] = useState(0);
  const [syncedAt, setSyncedAt] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function refreshStatus() {
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    const [snap, exs, outbox] = await Promise.all([readOfflineSnapshot(), readOfflineExercises(), readOutbox()]);
    setExCount(exs?.length ?? 0);
    setSyncedAt(snap?.syncedAt ?? '');
    setPendingCount(outbox.length);
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
      setSwReady(Boolean(reg?.active || navigator.serviceWorker.controller));
    }
  }

  useEffect(() => {
    void refreshStatus();
    const onChange = () => void refreshStatus();
    window.addEventListener('online', onChange);
    window.addEventListener('offline', onChange);
    return () => {
      window.removeEventListener('online', onChange);
      window.removeEventListener('offline', onChange);
    };
  }, []);

  async function handleSync() {
    setBusy(true);
    setMsg('');
    try {
      const flushed = await flushOfflineOutbox();
      const res = await syncOfflineBootstrap();
      await refreshStatus();
      if (res) setMsg(flushed > 0 ? `断网时记的 ${flushed} 条已同步，断网也能用` : '已更新，断网也能用');
      else setMsg('暂时连不上，先用手机里的数据');
    } catch {
      setMsg('更新失败，请确认连着同一网络后重试');
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    setBusy(true);
    setMsg('');
    try {
      const json = await exportOfflineBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fitcheck-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg('备份已导出');
    } catch {
      setMsg('导出失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setMsg('');
    try {
      const text = await file.text();
      const res = await importOfflineBackupJson(text);
      await refreshStatus();
      setMsg(`已恢复：${res.planCount} 项计划、${res.setsCount} 组记录`);
    } catch (e) {
      setMsg((e as Error).message || '恢复失败');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  // 说人话：状态写成用户关心的「能不能断网用」，不写离线包、缓存了多少动作
  const status = !online
    ? '现在没网，用的是手机里的数据'
    : swReady && exCount > 0
      ? '已就绪'
      : exCount > 0
        ? '还差一步'
        : '还没准备';

  return (
    <section className="me-group" aria-label="断网使用与备份">
      <h2 className="me-group-title">断网使用与备份</h2>
      <ul className="me-rows is-group">
        <li>
          <button type="button" className="me-row" disabled={busy || !online} onClick={() => void handleSync()}>
            <span className="me-row-label">断网使用</span>
            <span className="me-row-value">{busy ? '更新中…' : pendingCount > 0 ? `${pendingCount} 条等联网同步` : status}</span>
            <span className="me-row-act">{exCount > 0 ? '更新' : '准备'}</span>
          </button>
        </li>
        {!swReady && (
          <li>
            <a className="me-row" href="/api/cert">
              <span className="me-row-label">允许手机断网打开</span>
              <span className="me-row-value">装一次信任证书</span>
              <span className="me-row-chev" aria-hidden="true">›</span>
            </a>
          </li>
        )}
        <li>
          <button type="button" className="me-row" disabled={busy} onClick={() => void handleExport()}>
            <span className="me-row-label">导出备份</span>
            <span className="me-row-value">{syncedAt ? '存到「文件」或 iCloud' : ''}</span>
            <span className="me-row-chev" aria-hidden="true">›</span>
          </button>
        </li>
        <li>
          <button type="button" className="me-row" disabled={busy} onClick={() => fileRef.current?.click()}>
            <span className="me-row-label">从备份恢复</span>
            <span className="me-row-value" />
            <span className="me-row-chev" aria-hidden="true">›</span>
          </button>
        </li>
      </ul>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={(e) => void handleImport(e.target.files?.[0])}
      />
      {msg && <p className="me-group-msg" role="status">{msg}</p>}
    </section>
  );
}
