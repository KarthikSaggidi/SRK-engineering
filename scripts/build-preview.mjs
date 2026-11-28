import { build } from 'esbuild';
await build({
  entryPoints: ['src/lib/paged-frame.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['chrome111', 'safari16'],
  outfile: 'public/paged-preview.js',
  minify: true,
  legalComments: 'eof',
});
