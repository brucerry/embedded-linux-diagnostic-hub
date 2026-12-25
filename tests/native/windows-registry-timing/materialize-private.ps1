# Pure private source materializer. Dot sourcing defines functions only; no IO/effects.
function NeedTimingSource([bool]$ok){if(-not $ok){throw 'timing-source-refused'}}
function ReplaceTimingLiteral([string]$source,[string]$old,[string]$new){
  NeedTimingSource (-not [string]::IsNullOrEmpty($old) -and $old -cne $new -and $source.IndexOf($old,[StringComparison]::Ordinal) -ge 0 -and
    $source.IndexOf($old,[StringComparison]::Ordinal) -eq $source.LastIndexOf($old,[StringComparison]::Ordinal) -and -not $source.Contains($new,[StringComparison]::Ordinal))
  $after=$source.Replace($old,$new,[StringComparison]::Ordinal)
  NeedTimingSource ($after.IndexOf($new,[StringComparison]::Ordinal) -eq $after.LastIndexOf($new,[StringComparison]::Ordinal) -and
    $after.Replace($new,$old,[StringComparison]::Ordinal) -ceq $source)
  return $after
}
function HexTiming([string]$v,[int]$length){NeedTimingSource ($length -in @(40,64) -and $v.Length -eq $length -and $v -cmatch '\A[a-f0-9]+\z')}
function TimingLocal([string]$v){
  NeedTimingSource ($v.Length -ge 4 -and $v.Length -le 240 -and $v -cmatch '\A[A-Z]:\\[\x20-\x7e]+\z' -and
    $v.IndexOf('/',3) -lt 0 -and $v.IndexOf(':',2) -lt 0 -and $v -notmatch '["''<>|?*]' -and [IO.Path]::GetFullPath($v) -ceq $v)
  foreach($part in $v.Substring(3).Split('\')){NeedTimingSource ($part.Length -gt 0 -and $part -notmatch '[. ]$' -and $part -notmatch '\A(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9])(?:\.|\z)')}
}
function RenderTimingWorkerProvider([string]$source,[string]$programData,[string]$nonce){
  HexTiming $nonce 64;TimingLocal $programData
  $stage=Join-Path $programData ('HubRegistryTiming-'+$nonce.Substring(0,32));$record=Join-Path $stage 'registry-timing-plan.json'
  TimingLocal $record
  $old="    // one literal return with exact path+nonce. No active provider exists.`n    return undefined;"
  $recordJS=ConvertTo-Json -InputObject $record -Compress;$nonceJS=ConvertTo-Json -InputObject $nonce -Compress
  $new="    // exact selected literal for the private same-job diagnostic only.`n    return Object.freeze({ recordPath: "+$recordJS+", nonce: "+$nonceJS+" });"
  return ReplaceTimingLiteral $source $old $new
}
function RenderTimingHostSelection([string]$source,$s,[string]$programData,[string]$runnerTemp){
  HexTiming $s.nonce 64;HexTiming $s.commit 40;HexTiming $s.sourceTree 40
  foreach($n in @('nodeSHA256','rendererSHA256','descriptorSHA256')){HexTiming ($s.$n) 64}
  NeedTimingSource ($s.version -ceq '0.6.0' -and $s.nodeBytes -is [long] -and $s.nodeBytes -gt 0 -and $s.nodeBytes -le 536870912 -and
    $s.rendererBytes -is [long] -and $s.rendererBytes -gt 0 -and $s.rendererBytes -le 2097152 -and
    $s.descriptorBytes -is [long] -and $s.descriptorBytes -gt 0 -and $s.descriptorBytes -le 4194304)
  TimingLocal $programData;TimingLocal $runnerTemp
  $stage=Join-Path $programData ('HubRegistryTiming-'+$s.nonce.Substring(0,32))
  $tools=Join-Path $runnerTemp ('HubRegistryTimingTools-'+$s.nonce.Substring(0,32))
  NeedTimingSource ($s.stage -ceq $stage -and $s.package -ceq (Join-Path $stage 'payload') -and $s.recordPath -ceq (Join-Path $stage 'registry-timing-plan.json') -and
    $s.toolRoot -ceq $tools -and $s.rendererPath -ceq (Join-Path $tools 'registry-timing-host-record.cjs') -and [IO.Path]::GetFileName($s.nodePath) -ceq 'node.exe')
  $parts=[Collections.Generic.List[string]]::new()
  foreach($n in @('commit','sourceTree','nonce','version','stage','package','recordPath','toolRoot','nodePath','nodeSHA256','rendererPath','rendererSHA256','descriptorSHA256')){
    $v=[string]$s.$n
    if($n -cin @('stage','package','recordPath','toolRoot','nodePath','rendererPath')){TimingLocal $v}
    NeedTimingSource ($v -cmatch '\A[\x20-\x7e]+\z' -and -not $v.Contains("'"))
    $parts.Add($n+"='"+$v+"'")
  }
  foreach($n in @('nodeBytes','rendererBytes','descriptorBytes')){$parts.Add($n+'='+($s.$n).ToString([Globalization.CultureInfo]::InvariantCulture)+'L')}
  $old='  return $null # DORMANT exact literal; no caller or environment override'
  $new='  return [pscustomobject]@{'+($parts -join ';')+'}'
  return ReplaceTimingLiteral $source $old $new
}
function RenderTimingWrapperSelection([string]$source,$s,[string]$runnerTemp){
  HexTiming $s.nonce 64;HexTiming $s.commit 40;HexTiming $s.hostSHA256 64;TimingLocal $runnerTemp
  $tools=Join-Path $runnerTemp ('HubRegistryTimingTools-'+$s.nonce.Substring(0,32))
  NeedTimingSource ($s.toolRoot -ceq $tools -and $s.hostPath -ceq (Join-Path $tools 'run.ps1') -and $s.hostBytes -is [long] -and $s.hostBytes -gt 0 -and $s.hostBytes -le 65536)
  $parts=[Collections.Generic.List[string]]::new()
  foreach($n in @('commit','nonce','toolRoot','hostPath','hostSHA256')){
    $v=[string]$s.$n;if($n -cin @('toolRoot','hostPath')){TimingLocal $v};NeedTimingSource (-not $v.Contains("'"))
    $parts.Add($n+"='"+$v+"'")
  }
  $parts.Add('hostBytes='+$s.hostBytes.ToString([Globalization.CultureInfo]::InvariantCulture)+'L')
  return ReplaceTimingLiteral $source 'function SelectedTimingWrapper { return $null }' ('function SelectedTimingWrapper { return [pscustomobject]@{'+($parts -join ';')+'} }')
}
