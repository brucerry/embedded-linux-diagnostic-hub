function Confirm-OwnedRemovalResult {
    param([Parameter(Mandatory)][string]$ExpectedScopeDigest,
          [Parameter(Mandatory)][string]$ExpectedUninstallerDigest,
          [Parameter(Mandatory)][string]$ExpectedAccountSid,
          [Parameter(Mandatory)][System.Collections.IDictionary]$Ui,
          [Parameter(Mandatory)][System.Collections.IDictionary]$Baseline,
          [Parameter(Mandatory)][System.Collections.IDictionary]$After)
    foreach($d in @($ExpectedScopeDigest,$ExpectedUninstallerDigest)){
        if($d -cnotmatch '^[a-f0-9]{64}$'){throw 'Refused invalid run identity.'}
    }
    if($ExpectedAccountSid -cnotmatch '^S-1-5-21-(?:[0-9]{1,10}-){3}[0-9]{1,10}$' -or
       $Ui.ScopeDigest -cne $ExpectedScopeDigest -or $Ui.UninstallerDigest -cne $ExpectedUninstallerDigest -or
       $Ui.AccountSid -cne $ExpectedAccountSid -or $Ui.StandardToken -isnot [bool] -or -not $Ui.StandardToken){
       throw 'Refused unbound Windows UI evidence.'
    }
    if($Ui.Stages -isnot [array] -or $Ui.Stages.Count -ne 3 -or
       (($Ui.Stages -join ',') -cne 'Confirm,Remove,Finish') -or
       $Ui.ExitCode -isnot [int] -or $Ui.ExitCode -ne 0 -or
       $Ui.AllOwnedProcessesExited -isnot [bool] -or -not $Ui.AllOwnedProcessesExited){
        throw 'Refused incomplete Windows UI evidence.'
    }
    # The observer must classify missing vs inaccessible before passing a status.
    if($Baseline.Install -cne 'present' -or $Baseline.Registry -cne 'present' -or $After.Install -cne 'absent' -or $After.Registry -cne 'absent'){
        throw 'Refused incomplete removal evidence.'
    }
    foreach($root in @('Profile','Control','SettingsFixture','ReportFixture')){
        if($Baseline[$root] -cnotmatch '^[A-F0-9]{64}$' -or $After[$root] -cne $Baseline[$root]){
            throw ('Refused changed retained {0}.' -f $root.ToLowerInvariant())
        }
    }
    if($Baseline.SettingsFixture -ceq $Baseline.ReportFixture){throw 'Refused indistinguishable retained fixtures.'}
    [pscustomobject]@{RemoveObserved=$true;RetainedProfile=$true;RetainedControl=$true;FullReleaseAcceptance=$false}
}
