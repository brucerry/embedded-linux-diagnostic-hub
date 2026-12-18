import { expect, test } from '@playwright/test';
import { installDesktop } from './fixtures/desktop';
import { installSerial } from './fixtures/serial';

for (const width of [640, 1440]) {
    test(`workspace copy stays removed without hiding controls at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 960 });
        await installDesktop(page);
        await installSerial(page);
        await page.goto('/');
        const nav = page.locator('.primary-nav');
        const main = page.locator('main');
        const copy =
            /EMBEDDED LINUX, UNDERSTOOD|Every interface\. Every insight|Ubuntu · Debian · OpenWrt · BusyBox|Connect your target device to collect diagnostics|Connect a target to start updates|Inspect system capabilities and the evidence|Run commands on your connected device|Commands use your SSH user's permissions|Local UART access through ports|Reception continues across workspace tabs|Build and review connected SSH or Serial command flows/;
        const assertClean = async () => {
            await expect(main.locator('.workspace-footer')).toHaveCount(0);
            await expect(main.locator('.page-heading h1')).toBeVisible();
            await expect(main).not.toContainText(copy);
        };

        await expect(main.getByText('NOT CONNECTED', { exact: true })).toBeVisible();
        await expect(
            main
                .locator('.heading-actions')
                .getByRole('button', { name: 'Import report', exact: true })
                .first(),
        ).toBeVisible();
        await expect(main.getByRole('switch', { name: 'Live updates' })).toBeVisible();
        await assertClean();
        await nav.getByRole('button', { name: /^Diagnostics/ }).click();
        await expect(
            main
                .locator('.heading-actions')
                .getByRole('button', { name: 'Import report', exact: true })
                .first(),
        ).toBeVisible();
        await assertClean();

        await nav.getByRole('button', { name: 'Terminal', exact: true }).click();
        const terminal = main.getByRole('region', { name: 'Connected device terminal' });
        await expect(terminal.getByText('Disconnected', { exact: true })).toBeVisible();
        await expect(terminal.getByText('Connect a device', { exact: true })).toHaveCount(0);
        await assertClean();

        await nav.getByRole('button', { name: 'Serial', exact: true }).click();
        const serial = main.getByRole('region', { name: 'Local serial terminal' });
        await expect(serial.getByLabel('Serial Enter sequence')).toBeVisible();
        await expect(serial.getByRole('button', { name: 'Connect', exact: true })).toBeVisible();
        await assertClean();

        await nav.getByRole('button', { name: 'Automation', exact: true }).click();
        await expect(
            main.getByRole('navigation', { name: 'Automation setup steps' }),
        ).toBeVisible();
        await assertClean();
    });
}
