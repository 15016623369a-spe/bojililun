'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import IntroLoginScreen from './IntroLoginScreen';

export default function IntroFirstVisitGate() {
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (pathname !== '/log') {
      setShow(false);
      return;
    }
    try {
      if (sessionStorage.getItem('fc_intro_done') !== '1') {
        setShow(true);
      }
    } catch {
      setShow(false);
    }
  }, [pathname]);

  if (!show) return null;
  return <IntroLoginScreen onEnter={() => setShow(false)} />;
}
