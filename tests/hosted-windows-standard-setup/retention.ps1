. (Join-Path $PSScriptRoot 'collect.ps1')
function Get-HubRetentionRoots([string]$Profile,[string]$Control) {
    $a=Assert-PlainRetentionDirectory $Profile
    $b=Assert-PlainRetentionDirectory $Control
    $sep=[IO.Path]::DirectorySeparatorChar
    if($a.Equals($b,[StringComparison]::OrdinalIgnoreCase) -or
       $a.StartsWith($b.TrimEnd($sep)+$sep,[StringComparison]::OrdinalIgnoreCase) -or
       $b.StartsWith($a.TrimEnd($sep)+$sep,[StringComparison]::OrdinalIgnoreCase)){
        throw 'Retention roots overlap.'
    }
    return @($a,$b)
}
function New-HubOwnedRetentionMarkers([string]$Profile,[string]$Control,[string]$FixtureId) {
    if($FixtureId -cnotmatch '^[0-9a-f]{32}$'){throw 'Invalid fixture identity.'}
    $a,$b=Get-HubRetentionRoots $Profile $Control
    $entries=[ordered]@{}
    $entries[(Join-Path $a 'hub-ci-settings.fixture')]='settings'
    $entries[(Join-Path $a 'hub-ci-report.fixture')]='report'
    $entries[(Join-Path $b 'hub-ci-outside.fixture')]='outside'
    # The enclosing hosted harness must already bind both roots to its disposable account.
    # CreateNew fails on any pre-existing member; never replace a user file.
    foreach($path in $entries.Keys){
        if(Test-Path -LiteralPath $path){throw 'Existing retention marker refused.'}
    }
    foreach($path in $entries.Keys){
        $bytes=[Text.Encoding]::UTF8.GetBytes('Hub hosted retention '+$entries[$path]+' '+$FixtureId)
        $s=[IO.File]::Open($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
        try{$s.Write($bytes,0,$bytes.Length);$s.Flush($true)}finally{$s.Dispose()}
    }
}
function Get-HubOwnedRetainedContent([string]$Profile,[string]$Control) {
    $a,$b=Get-HubRetentionRoots $Profile $Control
    return @{
        Profile=(Get-ConfirmTree $a 1000 134217728)
        Control=(Get-ConfirmTree $b 20 65536)
        SettingsFixture=(Get-RetainedMarkerHash $a 'hub-ci-settings.fixture')
        ReportFixture=(Get-RetainedMarkerHash $a 'hub-ci-report.fixture')
    }
}
function Test-HubOwnedRetainedContent([Collections.IDictionary]$Baseline,[Collections.IDictionary]$Current) {
    if($null -eq $Baseline -or $null -eq $Current -or $Baseline.SettingsFixture -ceq $Baseline.ReportFixture){return $false}
    foreach($key in @('Profile','Control','SettingsFixture','ReportFixture')){
        if($Baseline[$key] -cnotmatch '^[A-F0-9]{64}$' -or $Current[$key] -cne $Baseline[$key]){return $false}
    }
    return $true
}
