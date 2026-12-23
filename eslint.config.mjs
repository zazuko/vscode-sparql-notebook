import { defineConfig, globalIgnores } from 'eslint/config';
import tseslintPlugin from '@typescript-eslint/eslint-plugin';

export default defineConfig([
  globalIgnores([
    'out/**',
    'dist/**',
    '**/*.d.ts',
    'src/webview/**',
  ]),
  ...tseslintPlugin.configs['flat/recommended'],
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    rules: {
      '@typescript-eslint/naming-convention': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      curly: 'warn',
      eqeqeq: 'warn',
      'no-throw-literal': 'warn',
    },
  },
]);
