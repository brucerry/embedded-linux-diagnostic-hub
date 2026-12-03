param([AllowEmptyString()][string]$Output)
if ($Output.Length -gt 16384) { throw 'Trace input exceeded its bound.' }
$phase = 'welcome|location|options|review|finish'
$modal = 'elevated-user|worker-no-result|location-refused|payload-refused|process-inspection-refused|worker-identity-refused|worker-lock-refused|staging-space-refused|embedded-uninstaller-refused|maintenance-lock-refused|consent-refused|request-refused|unclassified'
$states = 'root-missing|root-ambiguous|root-enumeration-failed|modal-enumeration-failed|modal-ambiguous|root-disabled-without-modal|location-still-visible|review-still-visible|finish-visible|finish-button-without-exact-heading|apply-visible|root-stage-unclassified'
$patterns = @(
    "^owned-install-stage ($phase) confirmed after-ms=[0-9]{1,6}$",
    "^owned-install-action-refused phase=($phase)$",
    "^owned-install-early-exit phase=($phase); code=-?[0-9]{1,10}$",
    "^owned-install-apply ($states|owned-modal:($modal))$",
    '^owned-install-review-click posted$',
    '^owned-install-callbacks review=(True|False); applied=(True|False); finish=(True|False)$'
)
$lines = @($Output -split '\r?\n' | Where-Object { $line = $_; @($patterns | Where-Object { $line -cmatch $_ }).Count -eq 1 })
if ($lines.Count -gt 48) { throw 'Trace record count exceeded its bound.' }
$lines
