function Get-ConfirmPhaseReceipt {
    param([AllowEmptyString()][string]$Output)
    if ($null -eq $Output -or $Output.Length -gt 16384) { return $null }
    $markers = @('owned-confirm-loading','owned-confirm-compiled','finish-action-posted','installer-exit-and-callbacks-verified','installed-files-verified','app-process-started','app-standard-window-verified','app-and-helpers-retired','owned-confirm-snapshot-started','owned-confirm-snapshot-taken','owned-confirm-hosted-scope-bound','owned-confirm-before-start','owned-confirm-readonly-retired')
    $observe = @('not-verified','unclassified','owned-no-click-scope','interactive-session','create-owned-job','launch-installed-uninstaller','assign-owned-job','resume-owned-launcher','event-budget','wait-owned-events','owned-confirm-text','owned-event-job-session','owned-live-process','owned-creation','owned-standard-event-token','mapped-installed-uninstaller','owned-parent-link','mapped-owned-relocation','retain-relocated-process','mapped-no-consent-probe','probe-single-worker','probe-descendant-system-powershell','probe-descendant-worker-other','probe-descendant-mapped-app','probe-descendant-other-powershell','probe-descendant-other-parent','probe-descendant-unclassified','probe-worker-parent','probe-worker-image','probe-request-content','owned-process-exit','continue-owned-event','probe-ini-refused','confirm-ended')
    $last = 'unobserved'
    $observed = 0
    $failure = 'unobserved'
    foreach($line in ($Output -split '\r?\n')){
        if($line -cmatch '^HUB_SETUP_MILESTONE ([a-z-]{1,64})$' -and $Matches[1] -cin $markers) { $last=$Matches[1];$observed++ }
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=compile; reason=(CS[0-9]{4}|load-refused)$'){$failure='compile:'+$Matches[1]}
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=observe; reason=([A-Za-z0-9-]{1,48})$' -and $Matches[1] -cin $observe){$failure='observe:'+$Matches[1]}
        elseif($line -ceq 'HUB_CONFIRM_FAILURE phase=scope; reason=scope-refused'){$failure='scope:scope-refused'}
        elseif($line -cmatch '^HUB_CONFIRM_FAILURE phase=snapshot; reason=(install|profile|control|shortcuts|registry):(directory-refused|entry-refused|byte-bound|length-changed|entry-changed|escaped-root|unexpected-shortcut|registry-missing|registry-shape|registry-values|missing-item|access-denied|io-error|other)$'){$failure='snapshot:'+$Matches[1]+':'+$Matches[2]}
        elseif($line -cmatch '^HUB_STANDARD_SETUP_FAILURE phase=(setup-start|welcome|location|options|review|finish|installer-exit|installed-inventory|app-launch-exit|remove-admission); reason=(stage-timeout|early-exit|finish-missing-record|action-refused|other)$' -and $failure -ceq 'unobserved'){$failure=$Matches[1]+':'+$Matches[2]}
    }
    [ordered]@{lastMarker=$last;markers=$observed;failure=$failure;failureScopeOnly=$true}
}
