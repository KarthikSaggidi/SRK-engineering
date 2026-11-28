import { defineConfig, globalIgnores } from 'eslint/config';
import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';
export default defineConfig([
  ...next,
  ...ts,
  globalIgnores([
    '.next/**',
    '.next-dev/**',
    'public/paged-preview.js',
    '**/node_modules/**',
    'playwright-report/**',
    'test-results/**',
    'artifacts/**',
    '.local/**',
    'tmp/**',
  ]),
  {
    rules: {
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      '@next/next/no-img-element': 'off',
    },
  },
]);
