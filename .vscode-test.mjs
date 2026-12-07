import { defineConfig } from '@vscode/test-cli';

// The tests run in the oldest VS Code the extension supports (`engines.vscode` in package.json), so
// an API that version lacks fails here rather than for a user. Raise the two together.
export default defineConfig({
    files: 'out/**/*.test.js',
    version: '1.116.0',
    mocha: {
        ui: 'tdd',
        timeout: 20000,
    },
});
