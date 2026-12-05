import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: './tests/ui',
    testMatch: /observed-activity-release-retry\.spec\.ts$/,
    workers: 1,
    retries: 0,
    timeout: 45000,
    use: {
        baseURL: 'http://127.0.0.1:4187',
        browserName: 'chromium',
        viewport: { width: 1440, height: 1050 },
        trace: 'off',
        launchOptions: {executablePath: process.env.HUB_TEST_CHROME, chromiumSandbox: true},
    },
    webServer: {
        command: 'node node_modules/vite/bin/vite.js preview --mode web --host 127.0.0.1 --port 4187 --strictPort --outDir private-observed-renderer',
        env: { WEB_BASE_PATH: '/' },
        url: 'http://127.0.0.1:4187',
        reuseExistingServer: false,
        timeout: 20000,
    },
    reporter: 'list',
});
