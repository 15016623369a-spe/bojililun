'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * 数字从 0 数到目标值：只给「刚记下的那一张卡」用，告诉用户这次记进去了多少。
 * 服务端先渲染最终值；减少动态效果时直接显示最终值。
 */
export default function CountUp({ value, run }: { value: string; run: boolean }) {
  const [shown, setShown] = useState(value);
  const frame = useRef(0);

  useEffect(() => {
    setShown(value);
    const target = Number(value.replace(/,/g, ''));
    if (!run || !Number.isFinite(target) || target === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const decimals = (value.split('.')[1] ?? '').length;
    const format = (n: number) => n.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const start = performance.now();
    const duration = 900;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // 指数减速：前段快、后段慢慢落定，像拨盘
      const eased = t === 1 ? 1 : 1 - 2 ** (-10 * t);
      setShown(format(target * eased));
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    setShown(format(0));
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [value, run]);

  return <>{shown}</>;
}
