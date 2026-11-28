import { build } from 'esbuild';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
const result = await build({
  entryPoints: ['src/lib/paged-frame.ts'],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['chrome111', 'safari16'],
  outfile: 'public/paged-preview.js',
  minify: true,
  legalComments: 'eof',
  write: false,
});
const output = result.outputFiles[0];
const previous = await readFile(output.path).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
// Leave identical assets untouched so builds do not invalidate a live preview.
// Publish changed assets atomically so a request cannot read a partial bundle.
if (!previous?.equals(output.contents)) {
  await mkdir('public', { recursive: true });
  const temporary = `${output.path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, output.contents, { flag: 'wx' });
    await rename(temporary, output.path);
  } finally {
    await rm(temporary, { force: true });
  }
}
