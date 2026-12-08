from pathlib import Path

def insert(file, old, new):
    p=Path(file)
    s=p.read_text()
    if s.count(old)!=1: raise ValueError('unexpected observer source')
    p.write_text(s.replace(old,new))

reason=Path(__file__).with_name('review-reason.ts').read_text()
review=Path('electron/linux-review-reason-observer.ts')
with review.open('x') as out: out.write(reason)

entry='scripts/linux-setup-install.cts'
owner='electron/linux-permanent-setup.ts'
insert(entry,"import path from 'node:path';","import path from 'node:path';\nimport { linuxHeldReviewValidationReason } from '../electron/linux-permanent-setup';")
insert(owner,"import path from 'node:path';","import path from 'node:path';\nimport { reviewFailureKind } from './linux-review-reason-observer';")
insert(entry,'    const terminal = linuxTerminalPrompt();', '''    const realTerminal = linuxTerminalPrompt();
    let reviewMark = 'not-entered';
    const terminal: typeof realTerminal = {
        hasPending: () => realTerminal.hasPending(),
        async review(request) {
            reviewMark = 'entered';
            try {
                const reply = await realTerminal.review(request);
                reviewMark = 'returned';
                return reply;
            } catch (error) {
                reviewMark = 'threw';
                throw error;
            }
        },
    };''')
m='        setInterval(() => {}, 60000);\n        try {'
insert(entry,m,m+r'''
            process.stdout.write('DH_INSTALL_REVIEW_WITNESS ' + JSON.stringify({
                review: reviewMark,
                pending: terminal.hasPending(),
                phaseBeforeHold: custody.phaseBeforeHold,
                validationReason: reviewMark === 'not-entered'
                    ? linuxHeldReviewValidationReason(result.owner)
                    : 'not-applicable',
            }) + '\n');''')
m='        state.primarySet = true;\n        state.primary = error; // Preserve Error'
insert(owner,m,'        heldPhase.set(owner, state.phase);\n'+m)
m='/** Pure custody summary.'
insert(owner,m,'''const heldPhase = new WeakMap<object, string>();

export function linuxHeldReviewValidationReason(owner: object): string {
    if (heldPhase.get(owner) !== 'prompt') return 'not-applicable';
    return reviewFailureKind(owners.get(owner)?.primary);
}

'''+m)
m='        primarySet: state.primarySet,'
insert(owner,m,m+'\n        phaseBeforeHold: heldPhase.get(owner) ?? null,')
