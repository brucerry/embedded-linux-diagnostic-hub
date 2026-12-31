import { installProductSerial } from './memory-product-serial';

// Separate same-origin parent for a real, non-automation-mode visibility check. It is not
// served under the app scope. Every response inside the child comes from the approved Web ZIP.
const frame = document.querySelector('iframe')!;
const send = async (row: unknown) => {
    const response = await fetch(location.href, { method: 'POST', body: JSON.stringify(row) });
    if (!response.ok) throw Error('Visibility acknowledgement failed.');
};
async function check() {
    const child = frame.contentWindow!;
    const doc = frame.contentDocument!;
    const serial = installProductSerial((child as any).Uint8Array);
    Object.defineProperty(child.navigator, 'serial', {
        value: (navigator as any).serial,
        configurable: true,
    });
    serial.configure({ bytes: 64, holdPrompt: true });
    const until = async <T>(label: string, get: () => T) => {
        for (let count = 0; count < 500; count++) {
            const value = get();
            if (value) return value;
            await new Promise((resolve) => setTimeout(resolve, 24));
        }
        throw Error('Timeout at ' + label);
    };
    const element = (name: string) =>
        until(name, () => doc.querySelector<HTMLElement>('[aria-label="' + name + '"]'));
    const button = async (name: string, container = 'body', partial = false) => {
        const b = await until(name, () =>
            Array.from(doc.querySelectorAll<HTMLButtonElement>(container + ' button')).find(
                (b) =>
                    !b.disabled &&
                    b.getClientRects().length > 0 &&
                    (partial ? b.textContent?.includes(name) : b.textContent?.trim() === name),
            ),
        );
        b.click();
    };
    const choose = async (name: string, value: string) => {
        const field = (await element(name)) as HTMLSelectElement;
        await until('option-' + name, () =>
            Array.from(field.options).some((option) => option.value === value),
        );
        field.value = value;
        field.dispatchEvent(new (child as any).Event('change', { bubbles: true }));
    };
    const fill = async (name: string, value: string) => {
        const field = await element(name);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(
            field,
            value,
        );
        field.dispatchEvent(new (child as any).Event('input', { bubbles: true }));
    };
    const setup = (name: string) => button(name, '.automation-guide-nav', true);
    (await element('Serial')).click();
    await choose('Local serial port', '0');
    await button('Connect', '.serial-page');
    await until(
        'actual serial open',
        () => serial.snapshot().opens === 1 && serial.snapshot().readerActive,
    );
    (await element('Automation')).click();
    await setup('Connection');
    await choose('Automation transport', 'serial');
    await fill('Serial completion prompt', 'qualification# ');
    await choose('Serial automation line ending', 'LF');
    await setup('Commands');
    await fill('Command 1 script', 'visibility-check');
    await setup('Review');
    await button('Run once', '[aria-label="Automation"]');
    await until(
        'held output',
        () => serial.snapshot().promptPending && serial.snapshot().promptHeld,
    );
    const facts = () => {
        const {
            writes,
            sent,
            produced,
            remaining,
            promptPending,
            promptHeld,
            generation,
            readerActive,
            writerActive,
            opens,
            closes,
        } = serial.snapshot();
        return {
            writes,
            sent,
            produced,
            remaining,
            promptPending,
            promptHeld,
            generation,
            readerActive,
            writerActive,
            opens,
            closes,
        };
    };
    const state = () => doc.querySelector('.automation-state')?.textContent?.trim().slice(0, 180);
    const restored = new Promise<void>((resolve, reject) => {
        let hidden = false;
        function changed(e: Event) {
            if (!e.isTrusted) return reject(Error('Synthetic visibility event.'));
            if (doc.visibilityState === 'hidden') {
                hidden = true;
                void send({
                    phase: 'hidden',
                    trusted: e.isTrusted,
                    visibility: doc.visibilityState,
                    facts: facts(),
                    state: state(),
                }).catch(reject);
            } else if (hidden && doc.visibilityState === 'visible') {
                doc.removeEventListener('visibilitychange', changed);
                void send({
                    phase: 'restored',
                    trusted: e.isTrusted,
                    visibility: doc.visibilityState,
                    facts: facts(),
                    state: state(),
                }).then(resolve, reject);
            }
        }
        doc.addEventListener('visibilitychange', changed);
    });
    await send({ phase: 'ready', visibility: doc.visibilityState, facts: facts(), state: state() });
    await restored;
    serial.releaseOutput();
    await until('complete', () => state()?.includes('Flow finished'));
    const finished = state();
    (await element('Serial')).click();
    await button('Disconnect', '.serial-page');
    await until('close', () => serial.snapshot().closes === 1 && !serial.snapshot().readerActive);
    await send({
        phase: 'closed',
        visibility: doc.visibilityState,
        facts: facts(),
        state: finished,
    });
}
frame.addEventListener(
    'load',
    () =>
        void check().catch((error) =>
            send({ phase: 'failed', message: String(error).slice(0, 200) }),
        ),
    { once: true },
);
frame.src = '/staged/diagnostic-hub/';
