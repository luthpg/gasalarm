import gasalarm from '@ciderjs/gasalarm/eslint';
import tseslint from 'typescript-eslint';

export default [
  {
    files: ['src/client/**/*.{ts,js}'],
    languageOptions: {
      parser: tseslint.parser,
    },
    plugins: {
      gasalarm,
    },
    rules: gasalarm.configs.client.rules,
  },
  {
    files: ['src/server/**/*.{ts,js}', 'src/shared/**/*.{ts,js}'],
    languageOptions: {
      parser: tseslint.parser,
    },
    plugins: {
      gasalarm,
    },
    rules: gasalarm.configs.recommended.rules,
  },
];
