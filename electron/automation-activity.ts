import { randomUUID } from 'node:crypto';
// One trusted renderer owns the lease. Minimize is eligible; suspend invalidates it.
export class AutomationActivity {
    private lease = '';
    private suspended = false;
    constructor(
        private throttle: (enabled: boolean) => void,
        private notify: (reason: string) => void,
        private blocked: () => boolean,
    ) {}
    acquire(): string {
        if (this.suspended || this.blocked())
            throw Error('Automation is unavailable during sleep or update.');
        if (this.lease) throw Error('Automation already owns background execution.');
        this.lease = randomUUID();
        this.throttle(false);
        return this.lease;
    }
    release(id: unknown) {
        if (typeof id === 'string' && id === this.lease) this.clear();
    }
    clear() {
        this.lease = '';
        this.throttle(true);
    }
    interrupt(reason: string) {
        const active = Boolean(this.lease);
        this.clear();
        if (active) this.notify(reason);
    }
    get sleeping() {
        return this.suspended;
    }
    suspend() {
        this.suspended = true;
        // Arming can be awaiting the clock or storage before the renderer owns
        // a lease. Fence that attempt too, even if it only resumes after wake.
        this.clear();
        this.notify('System slept. Arm explicitly to resume.');
    }
    resume() {
        this.suspended = false;
    }
}
