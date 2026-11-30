import React from 'react';
import { createRoot } from 'react-dom/client';
import RecordUndoNotice from '@/components/RecordUndoNotice';
import App from './App';
import { installApiRouter } from './platform/api-router';
import { installLocalPhotoObserver } from './platform/photo-dom-bridge';
import { initBrowserDatabase } from './platform/sqlite-engine';
import { syncThemeFromCookie } from './shims/next-headers';

import '@/app/globals.css';
import '@/app/journal.css';
import '@/app/replica.css';
import '@/app/visual.css';
import '@/app/plan-visual.css';
import '@/app/v-train.css';
import '@/app/v-train-focus.css';
import '@/app/v-record.css';
import '@/app/v-coach-preview.css';
import '@/app/v-review.css';
import '@/app/v-review-wall.css';
import '@/app/v-backdrop.css';
import '@/app/v-stats.css';
import '@/app/v-me.css';
import '@/app/v-extras.css';
import '@/app/exercise-detail.css';
import '@/app/motion.css';
import '@/app/theme-dark.css';

async function bootstrap() {
  syncThemeFromCookie();
  await initBrowserDatabase();
  installApiRouter();
  installLocalPhotoObserver();
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  createRoot(rootEl).render(
    <React.StrictMode>
      <App />
      <RecordUndoNotice />
    </React.StrictMode>,
  );
}

void bootstrap();
