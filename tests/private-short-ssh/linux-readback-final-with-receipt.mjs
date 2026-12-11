import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const sha = s => createHash('sha256').update(s).digest('hex');
const classifier = fileURLToPath(new URL('./linux-readback-owner-view.mjs', import.meta.url));
const receipt = fileURLToPath(new URL('./linux-readback-quit-receipt.mjs', import.meta.url));
const pins = {
    main:'b0dce4557c71fcbb11725f03b139730d92db31a8e94ed2b2f9b4f8422da5ccd4',
    native:'5798509d3566e63cda75bfd2fc7f33b91c6a9b28fd0bffe6e8b98e9ea11ee17d',
    quit:'dbf1db597252f0cdea41a41ace50d7922180195bdd377e96e3ce6e7f2ee3b17d',
    receipt:'8f05f50ffbda414fe1649c7fc2f228f09d86eec233ff31a8e684999a1f476751',
    classifier:'c895b5fbb6d3664ffbee4ed628ffb1b11a8016a0a031bbe38f313090bf268bcc'
};
export function observeFrozenQuit(main,native,quit,view,receiptSource) {
    for (const [key,body] of Object.entries({main,native,quit,classifier:view,receipt:receiptSource}))
        if (sha(body)!==pins[key]) throw Error('Frozen readback pin mismatch: '+key);
    const anchor="            if (outcome.status === 'ready') app.quit();";
    if(main.split(anchor).length!==2) throw Error('Ambiguous quit boundary');
    return 'import {linuxReadbackOwnerView as privateReadbackView} from '+JSON.stringify(classifier)+';\n'+'import {recordQuitEvidence as privateRecordQuit} from '+JSON.stringify(receipt)+';\n'+main.replace(anchor,`            if (outcome.status === 'ready') {
                try {
                    const owner = privateReadbackView(linuxSetupReadback?.summary() ?? null);
                    privateRecordQuit(app.getPath('userData'), {phase: quit.phase, ...owner});
                    Object.defineProperty(globalThis, '__privateLinuxReadbackAfterQuitJoin', {
                        value: Object.freeze({phase: quit.phase, ...owner}),
                        writable: false, configurable: false, enumerable: false,
                    });
                } catch {
                    // Missing private evidence fails the diagnostic only, not normal quit.
                }
                app.quit();
            }`);
}
