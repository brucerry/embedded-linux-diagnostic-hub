function Get-ConfirmPhaseReceipt {
    param([AllowEmptyString()][string]$Output)
    if ($null -eq $Output -or $Output.Length -gt 16384) { return $null }
    $markers = @('owned-confirm-loading','owned-confirm-compiled','finish-action-posted','installer-exit-and-callbacks-verified','installed-files-verified','app-process-started','app-standard-window-verified','app-and-helpers-retired','owned-confirm-snapshot-started','owned-confirm-snapshot-taken','owned-confirm-before-start','owned-confirm-readonly-retired')
    $observe = @('not-verified','hosted-scope-refused','unclassified','owned-no-click-scope','interactive-session','create-owned-job','launch-installed-uninstaller','assign-owned-job','resume-owned-launcher','event-budget','wait-owned-events','owned-confirm-text','owned-event-job-session','owned-live-process','owned-creation','owned-standard-event-token','mapped-installed-uninstaller','owned-parent-link','mapped-owned-relocation','retain-relocated-process','probe-extra-worker-system-powershell','probe-extra-worker-wow-powershell','probe-extra-worker-same-image','probe-extra-same-role-crashpad','probe-extra-same-role-gpu','probe-extra-same-role-utility','probe-extra-same-role-utility-sandbox-disabled','probe-extra-same-role-utility-network-sandbox','probe-extra-same-role-utility-network-other-policy','probe-extra-same-role-utility-storage-sandbox','probe-extra-same-role-utility-storage-other-policy','probe-extra-same-role-utility-tracing','probe-extra-same-role-utility-other-service','probe-extra-same-role-renderer','probe-extra-same-role-ambiguous','probe-extra-same-role-unavailable','probe-extra-same-role-not-isolated-role','probe-extra-same-role-other','probe-extra-other-worker-child','probe-extra-relocated-child','probe-extra-unexpected-parent','probe-worker-parent','probe-worker-image','probe-worker-ini-fields','owned-process-exit','continue-owned-event','probe-ini-refused','confirm-ended')
    $last = 'unobserved'
    $observed = 0
    $failure = 'unobserved'
    $installBytes = $null
    foreach($line in ($Output -split '\r?\n')){
        if($line -cmatch '^HUB_SETUP_MILESTONE ([a-z-]{1,64})$' -and $Matches[1] -cin $markers) { $last=$Matches[1];$observed++ }
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=compile; reason=(CS[0-9]{4}|load-refused)$'){$failure='compile:'+$Matches[1]}
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=observe; reason=([A-Za-z0-9-]{1,48})$' -and $Matches[1] -cin $observe){$failure='observe:'+$Matches[1]}
        elseif($line -cmatch '^HUB_CONFIRM_INSTALL_BOUND bytes=([1-9][0-9]{0,9}); files=77$' -and [long]$Matches[1] -le 1073741824) {$installBytes=[long]$Matches[1]}
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=snapshot; reason=(install|profile|control|shortcuts|registry):(directory-refused|entry-refused|byte-bound|bad-install-contract|install-contract-hard-bound|unexpected-installed-file|installed-length-mismatch|installed-digest-mismatch|installed-files-missing|length-changed|entry-changed|escaped-root|unexpected-shortcut|registry-missing|registry-shape|registry-values|missing-item|access-denied|io-error|other)$'){$failure='snapshot:'+$Matches[1]+':'+$Matches[2]}
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=welcome; reason=(process-not-observable|enumeration-refused|no-owned-window|no-owned-dialog|expected-root-missing|expected-root-ambiguous|expected-root-hidden|expected-root-disabled|welcome-visible-at-deadline|welcome-heading-not-observed)$'){$failure='welcome:'+$Matches[1]}
        elseif($line -cmatch '^HUB_STANDARD_SETUP_FAILURE phase=(setup-start|welcome|location|options|review|finish|installer-exit|installed-inventory|app-launch-exit|remove-admission); reason=(stage-timeout|early-exit|finish-missing-record|action-refused|other)$' -and $failure -ceq 'unobserved'){$failure=$Matches[1]+':'+$Matches[2]}
    }
    [ordered]@{lastMarker=$last;markers=$observed;failure=$failure;expectedInstallBytes=$installBytes;failureScopeOnly=$true}
}
