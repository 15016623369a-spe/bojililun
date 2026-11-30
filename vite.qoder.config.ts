import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const ROOT = path.resolve(__dirname);

const OVERRIDE_MAP = new Map<string, string>([
  [path.join(ROOT, 'lib/db.ts'), path.join(ROOT, 'qoder/overrides/db.ts')],
  [path.join(ROOT, 'lib/exercise-anim.ts'), path.join(ROOT, 'qoder/overrides/exercise-anim.ts')],
  [path.join(ROOT, 'lib/offline-api.ts'), path.join(ROOT, 'qoder/overrides/offline-api.ts')],
  [path.join(ROOT, 'lib/core/backdrop.ts'), path.join(ROOT, 'qoder/overrides/lib-core/backdrop.ts')],
  [path.join(ROOT, 'lib/core/chat.ts'), path.join(ROOT, 'qoder/overrides/lib-core/chat.ts')],
  [path.join(ROOT, 'lib/core/coach.ts'), path.join(ROOT, 'qoder/overrides/lib-core/coach.ts')],
  [path.join(ROOT, 'app/api/backdrop/route.ts'), path.join(ROOT, 'qoder/overrides/app-api/backdrop-route.ts')],
  [path.join(ROOT, 'app/api/ledger/photo/[id]/route.ts'), path.join(ROOT, 'qoder/overrides/app-api/ledger-photo-route.ts')],
  [path.join(ROOT, 'app/api/photos/[id]/route.ts'), path.join(ROOT, 'qoder/overrides/app-api/photos-id-route.ts')],
  [path.join(ROOT, 'components/OfflineRuntime.tsx'), path.join(ROOT, 'qoder/overrides/components/OfflineRuntime.tsx')],
]);

function qoderOverridesPlugin(): Plugin {
  return {
    name: 'fitcheck-qoder-overrides',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || importer.includes('node_modules') || importer.includes('/qoder/overrides/')) return null;
      let candidate = '';
      if (source.startsWith('@/')) {
        candidate = path.join(ROOT, source.slice(2));
      } else if (source.startsWith('.')) {
        candidate = path.resolve(path.dirname(importer.split('?')[0]), source);
      } else {
        return null;
      }
      return (
        OVERRIDE_MAP.get(candidate) ??
        OVERRIDE_MAP.get(`${candidate}.ts`) ??
        OVERRIDE_MAP.get(`${candidate}.tsx`) ??
        null
      );
    },
    closeBundle() {
      const dist = path.join(ROOT, 'dist');
      if (!fs.existsSync(dist)) return;
      const prunePaths = [
        'models/athletes',
        'models/ecorche',
        'models/porcelain',
        'models/body.glb',
        'models/sculpture/fitcheck-sculpture-rodin-v1.glb',
        'models/sculpture/sculpture-muscle-ortho-v1.bin',
        'models/sculpture/female/fitcheck-sculpture-female-from-reference-v1.glb',
        'models/sculpture/female/fitcheck-sculpture-female-tripo-v1.glb',
        'models/sculpture/female/sculpture-muscle-female-slim-ortho-v1.bin',
        'sw.js',
      ];
      for (const rel of prunePaths) {
        fs.rmSync(path.join(dist, rel), { recursive: true, force: true });
      }
      // Keep dist ZIP safely under Qoder Sites' 50 MiB upload cap while keeping 100% of public/ intact in git
      const mp4Dir = path.join(dist, 'sculpture-exercises/mp4');
      if (fs.existsSync(mp4Dir)) {
        const mp4s = fs.readdirSync(mp4Dir).sort();
        for (const f of mp4s.slice(36)) {
          fs.rmSync(path.join(mp4Dir, f), { force: true });
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [qoderOverridesPlugin(), react()],
  resolve: {
    alias: [
      { find: /^@\/lib\/db$/, replacement: path.join(ROOT, 'qoder/overrides/db.ts') },
      { find: /^@\/lib\/exercise-anim$/, replacement: path.join(ROOT, 'qoder/overrides/exercise-anim.ts') },
      { find: /^@\/lib\/offline-api$/, replacement: path.join(ROOT, 'qoder/overrides/offline-api.ts') },
      { find: /^@\/lib\/core\/backdrop$/, replacement: path.join(ROOT, 'qoder/overrides/lib-core/backdrop.ts') },
      { find: /^@\/lib\/core\/chat$/, replacement: path.join(ROOT, 'qoder/overrides/lib-core/chat.ts') },
      { find: /^@\/lib\/core\/coach$/, replacement: path.join(ROOT, 'qoder/overrides/lib-core/coach.ts') },
      { find: /^@\/app\/api\/backdrop\/route$/, replacement: path.join(ROOT, 'qoder/overrides/app-api/backdrop-route.ts') },
      { find: /^@\/app\/api\/ledger\/photo\/\[id\]\/route$/, replacement: path.join(ROOT, 'qoder/overrides/app-api/ledger-photo-route.ts') },
      { find: /^@\/app\/api\/photos\/\[id\]\/route$/, replacement: path.join(ROOT, 'qoder/overrides/app-api/photos-id-route.ts') },
      { find: /^@\/components\/OfflineRuntime$/, replacement: path.join(ROOT, 'qoder/overrides/components/OfflineRuntime.tsx') },
      { find: /^@\//, replacement: `${ROOT}/` },
      { find: /^next$/, replacement: path.join(ROOT, 'qoder/src/shims/next-types.ts') },
      { find: /^next\/link$/, replacement: path.join(ROOT, 'qoder/src/shims/next-link.tsx') },
      { find: /^next\/navigation$/, replacement: path.join(ROOT, 'qoder/src/shims/next-navigation.ts') },
      { find: /^next\/headers$/, replacement: path.join(ROOT, 'qoder/src/shims/next-headers.ts') },
      { find: /^next\/server$/, replacement: path.join(ROOT, 'qoder/src/shims/next-server.ts') },
      { find: /^node:sqlite$/, replacement: path.join(ROOT, 'qoder/src/shims/node-sqlite.ts') },
      { find: /^node:crypto$/, replacement: path.join(ROOT, 'qoder/src/shims/node-crypto.ts') },
    ],
  },
  define: {
    'process.env.APP_TZ': JSON.stringify('Asia/Shanghai'),
    'process.env.AI_PROVIDER': JSON.stringify('mock'),
    'process.env.NODE_ENV': JSON.stringify(mode),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
}));
