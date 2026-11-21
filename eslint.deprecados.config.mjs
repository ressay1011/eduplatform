/**
 * ESLint con la regla `@typescript-eslint/no-deprecated`: busca uso de APIs
 * marcadas como deprecadas en los tipos (React, Node, TanStack, Nest…).
 *
 * No forma parte del `lint` normal porque necesita información de tipos y es
 * lento (~30 s el monorepo); se corre a demanda:
 *
 *   pnpm lint:deprecados
 *
 * Si algún día entra al CI, conviene medirlo antes: duplica el trabajo de
 * `tsc --noEmit`.
 */
import tseslint from 'typescript-eslint';

const FUENTES = [
  'apps/web/app/**/*.{ts,tsx}',
  'apps/web/components/**/*.{ts,tsx}',
  'apps/web/lib/**/*.{ts,tsx}',
  'apps/web/hooks/**/*.{ts,tsx}',
  'apps/api/src/**/*.ts',
  'packages/types/src/**/*.ts',
  'packages/database/src/**/*.ts',
];

export default tseslint.config({
  ignores: [
    '**/dist/**',
    '**/.next/**',
    '**/node_modules/**',
    '**/*.d.ts',
    '**/coverage/**',
    'docs/**',
    'diseno/**',
    'test-results/**',
    'playwright-report/**',
  ],
  files: FUENTES,
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      projectService: true,
      tsconfigRootDir: import.meta.dirname,
    },
  },
  plugins: { '@typescript-eslint': tseslint.plugin },
  rules: {
    '@typescript-eslint/no-deprecated': 'error',
  },
});
