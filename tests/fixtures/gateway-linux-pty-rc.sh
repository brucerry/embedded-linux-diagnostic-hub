# Fixed test-only startup; no input is accepted from the terminal.
[[ -t 0 && -t 1 && -t 2 && $HUB_PTY_STOP =~ ^[0-9]+$ ]] || exit 91
printf 'HUB_OWNED_PTY_READY\n'
IFS= read -r -u "$HUB_PTY_STOP" ignored
[[ $? == 1 && -z "$ignored" ]] || exit 92
exit 0
