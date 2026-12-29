import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './tests/portability',
    workers: 2,
    use: { trace: 'retain-on-failure' },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    ],
    reporter: [['list'], ['json', { outputFile: 'test-results/web-portability.json' }]],
});
