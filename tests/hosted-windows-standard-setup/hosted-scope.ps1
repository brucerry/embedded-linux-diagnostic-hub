function Confirm-OwnedHostedScope {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][System.Collections.IDictionary]$Trusted,
        [Parameter(Mandatory)][System.Collections.IDictionary]$Observed,
        [Parameter(Mandatory)][string]$ScopeDigest,
        [Parameter(Mandatory)][string]$FileDigest
    )
    if($ScopeDigest -cnotmatch '^[a-f0-9]{64}$' -or $FileDigest -cne $ScopeDigest) {throw 'Refused hosted scope digest.'}
    if($Trusted.Schema -cne '1' -or $Trusted.Purpose -cne 'normal-ui-owned-uninstall' -or
        $Trusted.Runner -cne 'github-hosted' -or $Trusted.OS -cne 'Windows' -or $Trusted.Arch -cne 'X64' -or $Trusted.Attempt -cne '1') {
        throw 'Refused standard hosted scope.'
    }
    if($Trusted.Source -cnotmatch '^[a-f0-9]{40}$' -or $Trusted.SetupDigest -cnotmatch '^[a-f0-9]{64}$' -or
        $Trusted.PayloadDigest -cnotmatch '^[a-f0-9]{64}$' -or $Trusted.RunId -cnotmatch '^[1-9][0-9]{6,19}$' -or
        $Trusted.AccountSid -cnotmatch '^S-1-5-21-(?:[0-9]{1,10}-){3}[0-9]{1,10}$') {throw 'Refused hosted scope identity.'}
    foreach($key in @('Runner','OS','Arch','Attempt','RunId','AccountSid','Source','SetupDigest','PayloadDigest')){
        if($Observed[$key] -isnot [string] -or $Trusted[$key] -cne $Observed[$key]){throw "Refused observed hosted field: $key."}
    }
    if($Observed.HasStandardToken -isnot [bool] -or -not $Observed.HasStandardToken -or
        $Observed.Interactive -isnot [bool] -or -not $Observed.Interactive -or
        $Observed.NoClickModePresent -isnot [bool] -or $Observed.NoClickModePresent) {throw 'Refused actual execution context.'}
    [pscustomobject]@{ScopeDigest=$ScopeDigest;AccountSid=$Trusted.AccountSid;ProductSource=$Trusted.Source;Prepared=$true;UninstallerStarted=$false}
}
