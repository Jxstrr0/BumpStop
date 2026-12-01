// Adapted from Mainline eslint.config.js (25 November 2026)
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  // src/persist/passportStamp.ts is the Longlight Passport kit, copied in from Kelbo.Website (passport/kit), so it isn't linted here.
  { ignores: ['dist/', 'node_modules/', 'public/', 'src/persist/passportStamp.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The offline worker runs in its own scope, not a page (plan PR 12).
    files: ['src/pwa/sw.js'],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    files: ['scripts/**/*.{js,mjs,ts}', '*.config.{js,ts}', 'tests/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    // The sim and its data tables are pure logic: no three, no DOM, no Math.random, no Date.now.
    // tests/simPurity.test.ts scans for the same things, plus the non-deterministic Math calls.
    files: ['src/sim/**/*.ts', 'src/data/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['three', 'three/*'], message: 'The sim must not import three.' },
            {
              group: ['**/render/**', '**/ui/**', '**/audio/**', '**/persist/**'],
              message: 'The sim must stay pure.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded RNG in src/sim/rng.ts.' },
        { object: 'Date', property: 'now', message: 'The sim has no wall clock.' },
      ],
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'localStorage', 'performance'],
    },
  },
)
