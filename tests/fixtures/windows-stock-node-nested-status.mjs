/** Finite synthetic nested child outcome. Never return child output or IDs. */
const childPhases = new Set(['scope','sid','admin','session','image','profile-registry','profile-path','output']);
export function nestedFailurePhase({ deadlineExpired, overflow, code, signal, stdout, stderr }) {
    if (deadlineExpired) return 'nested-passive-deadline';
    if (overflow) return 'nested-output-cap';
    if (code !== 0 || signal !== null) {
        const match = /^HUB_WINDOWS_STOCK_NESTED_PS_FAIL=([a-z-]+)\r?\n?$/.exec(stderr);
        if (match && childPhases.has(match[1])) return 'nested-child-'+match[1];
        return 'nested-child-exit';
    }
    if (stdout.trimEnd() !== 'HUB_WINDOWS_STOCK_MEMORY=nested-ps-exact-user-image') return 'nested-stdout';
    if (stderr.length !== 0) return 'nested-stderr';
    return null;
}
