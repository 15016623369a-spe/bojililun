'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** 服务端时钟和本机时钟的差：首屏是整页请求，一定是刚渲染的，用它量一次 */
let skewMs: number | null = null;
const STALE_MS = 2000;

/**
 * 页面内容可能来自客户端缓存：底栏把四个主页面整页预取（Next 对整页预取缓存 5 分钟），
 * 浏览器前进 / 后退也直接用缓存。记录类应用不能这样——练完、记完再切回来必须是新的数字，
 * 否则首屏会还挂着「训练中」。
 * 所以每页带上服务端渲染的时间；显示出来时如果这份内容已经旧了 2 秒以上，就向服务端要一次新的。
 */
export default function FreshPage({ renderedAt }: { renderedAt: number }) {
  const router = useRouter();

  useEffect(() => {
    const now = Date.now();
    if (skewMs === null) { skewMs = now - renderedAt; return; }
    if (now - renderedAt - skewMs > STALE_MS) router.refresh();
    // 只在这页显示出来那一刻判断一次；refresh 带来的新时间不用再判断
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // 从别的网站或锁屏回来，浏览器从往返缓存（bfcache）里直接还原整页
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) router.refresh(); };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, [router]);

  return null;
}
