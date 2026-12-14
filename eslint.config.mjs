import tseslint from 'typescript-eslint';

export default [
  { ignores: ['**/dist/**', '**/.astro/**', '**/.wrangler/**', 'test-results/**', 'playwright-report/**'] },
  ...tseslint.configs.recommended,
];
