import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';
export default defineConfig([
  globalIgnores(['node_modules', 'main.js', 'tests/**', 'eslint.config.mjs']),
  ...obsidianmd.configs.recommended,
  {files: ['src/*.cjs'], languageOptions: {globals: {Buffer: 'readonly', process: 'readonly', __PYTHON_BRIDGE__: 'readonly'}}},
]);
