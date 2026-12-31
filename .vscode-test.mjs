import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
	files: 'out/test/**/*.test.js',
	// Open the bundled sample project as the test workspace so the E2E suite can
	// exercise save/restore against real, on-disk files (see src/test/e2e.test.ts).
	workspaceFolder: './samples',
});
