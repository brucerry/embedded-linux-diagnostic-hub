# Loaded only by the owned diagnostic wrapper.
phase=runner_guard
mode=pending
stage_file=''
hub_annotation() {
    rc=$?
    trap - EXIT
    if (( rc != 0 )); then
        if ! node "$lane/annotate.cjs" "$mode" "$phase" "$stage_file"; then
            printf '::error title=Exact AppImage diagnostic stopped::phase receipt unavailable\n'
        fi
    fi
    exit "$rc"
}
trap hub_annotation EXIT
