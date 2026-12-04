import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setupActionPresentation } from '../../shared/setup-presentation.ts';
test('normal Repair review matches shipping text and does not use the install-only test mode', () => {
    const c=readFileSync('tests/hosted-windows-standard-setup/observer.cs','utf8');
    const nsis=readFileSync('build/windows-setup.nsi','utf8');
    const body=c.split('public static bool RepairReviewReady')[1].split('[DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet')[0];
    const {label,button}=setupActionPresentation('repair');
    assert.ok(body.includes(JSON.stringify(label)) && body.includes(JSON.stringify(button)));
    assert.ok(body.includes('61001,root') && body.includes('61002,"Start menu: No    Desktop: No    Launch: No"'));
    assert.ok(body.includes('Find(pid)!=w') && body.includes('GetProp(w,Intent)!=IntPtr.Zero'));
    assert.doesNotMatch(body,/PostMessage|SetProp|SendValue|Press\(/);
    assert.match(nsis,/Only the bound install with launch disabled is allowed/);
});

test('select only the exact repair item; normal Setup rereads it before Review', () => {
    const c=readFileSync('tests/hosted-windows-standard-setup/observer.cs','utf8');
    const nsis=readFileSync('build/windows-setup.nsi','utf8');
    const body=c.split('public static bool SelectRepairOption')[1].split('private const string RepairIntent')[0];
    assert.match(body,/0x0158,UIntPtr.MaxValue,"Repair application"/);
    assert.match(body,/index.ToUInt64\(\)>=count.ToUInt64\(\)/);
    assert.match(body,/current==index && ControlText\(box\)=="Repair application"/);
    assert.doesNotMatch(body,/PostMessage|SetProp|Press\(/);
    assert.match(nsis,/Function OptionsLeave\s+Call UpdateActionUI/);
});

test('repair consent and finish use a separate owned-window witness', () => {
    const c=readFileSync('tests/hosted-windows-standard-setup/observer.cs','utf8');
    const body=c.split('private const string RepairIntent')[1].split('private static bool BoundReviewRoot')[0];
    assert.match(body,/RepairReviewReady\(w,pid,root\)/);
    assert.match(body,/GetDlgItem\(w,1\)!=button/);
    assert.match(body,/GetProp\(review,RepairIntent\)==\(IntPtr\)1/);
    assert.match(body,/GetProp\(review,Intent\)==IntPtr.Zero/);
    assert.match(body,/ContainsStatic\(review,pid,"Application: "\+root\)/);
    assert.match(body,/ControlText\(button\).*!="Finish"/);
    assert.doesNotMatch(body,/SetProp\([^,]+,Intent,/);
});
