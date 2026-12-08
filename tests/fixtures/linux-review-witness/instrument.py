from pathlib import Path

def insert(file, old, new):
    p=Path(file)
    s=p.read_text()
    if s.count(old)!=1: raise ValueError('unexpected observer source')
    p.write_text(s.replace(old,new))

entry='scripts/linux-setup-install.cts'
owner='electron/linux-permanent-setup.ts'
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
            }) + '\n');''')
m='        state.primarySet = true;\n        state.primary = error; // Preserve Error'
insert(owner,m,'        heldPhase.set(owner, state.phase);\n'+m)
m='/** Pure custody summary.'
insert(owner,m,'const heldPhase = new WeakMap<object, string>();\n\n'+m)
m='        primarySet: state.primarySet,'
insert(owner,m,m+'\n        phaseBeforeHold: heldPhase.get(owner) ?? null,')
