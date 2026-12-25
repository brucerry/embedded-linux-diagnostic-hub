# Pure control driver; no account, registry, packaging, app or worker launch.
param()
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
function Need([bool]$ok){if(-not $ok){throw 'pure-refused'}}
function Parse([string]$src){
  $tokens=$null;$errors=$null
  $ast=[System.Management.Automation.Language.Parser]::ParseInput($src,[ref]$tokens,[ref]$errors)
  Need ($errors.Count -eq 0);return $ast
}
function ReadText([string]$p){return [Text.UTF8Encoding]::new($false,$true).GetString([IO.File]::ReadAllBytes($p))}
try{
  $worker=ReadText (Join-Path $env:GITHUB_WORKSPACE 'electron\registry-timing-private.ts')
  $hostSource=ReadText (Join-Path $PSScriptRoot 'run.ps1')
  $wrapper=ReadText (Join-Path $PSScriptRoot 'host-wrapper.ps1')
  $materializer=ReadText (Join-Path $PSScriptRoot 'materialize-private.ps1')
  $null=Parse $hostSource;$wrapperAst=Parse $wrapper;$materializerAst=Parse $materializer
  # Load only these reviewed pure function definitions, never host/wrapper main.
  $pure=@($materializerAst.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst]},$false))
  Need ($pure.Count -eq 7)
  $names=@('NeedTimingSource','ReplaceTimingLiteral','HexTiming','TimingLocal','RenderTimingWorkerProvider','RenderTimingHostSelection','RenderTimingWrapperSelection')
  for($i=0;$i -lt $names.Count;$i++){Need ($pure[$i].Name -ceq $names[$i])}
  . ([scriptblock]::Create(($pure|ForEach-Object{$_.Extent.Text}) -join "`n"))
  function Refuses($body){$failed=$false;try{& $body|Out-Null}catch{$failed=$true};Need $failed}
  $nonce='a'*64;$commit='b'*40;$tree='c'*40;$data='C:\ProgramData';$temp='C:\SyntheticTemp'
  $stage=Join-Path $data ('HubRegistryTiming-'+$nonce.Substring(0,32))
  $tools=Join-Path $temp ('HubRegistryTimingTools-'+$nonce.Substring(0,32))
  $w=RenderTimingWorkerProvider $worker $data $nonce
  Need ($w -cne $worker -and $w.Contains('Object.freeze({ recordPath:') -and $w.Contains($nonce) -and -not $w.Contains("    return undefined;`n}"))
  Refuses {RenderTimingWorkerProvider $worker $data ($nonce+"`n")}
  Refuses {RenderTimingWorkerProvider $worker 'C:\ProgramData\..\Bad' $nonce}
  Refuses {RenderTimingWorkerProvider ($worker+$worker) $data $nonce}
  Refuses {RenderTimingWorkerProvider $w $data $nonce}
  Need ((ReplaceTimingLiteral 'abc' 'b' '$') -ceq 'a$c')
  Refuses {ReplaceTimingLiteral 'abbc' 'b' 'z'}
  Refuses {ReplaceTimingLiteral 'abzc' 'b' 'z'}
  $s=[pscustomobject]@{commit=$commit;sourceTree=$tree;nonce=$nonce;version='0.6.0';stage=$stage;package=(Join-Path $stage 'payload');
    recordPath=(Join-Path $stage 'registry-timing-plan.json');toolRoot=$tools;nodePath='C:\SyntheticTools\node.exe';nodeBytes=1L;nodeSHA256=('d'*64);
    rendererPath=(Join-Path $tools 'registry-timing-host-record.cjs');rendererBytes=2L;rendererSHA256=('e'*64);descriptorBytes=3L;descriptorSHA256=('f'*64)}
  $h=RenderTimingHostSelection $hostSource $s $data $temp;$null=Parse $h;Need ($h.Contains("nonce='"+$nonce+"'") -and -not $h.Contains('return $null # DORMANT'))
  $s.descriptorBytes=0L;Refuses {RenderTimingHostSelection $hostSource $s $data $temp};$s.descriptorBytes=3L
  $s.recordPath='C:\Other\registry-timing-plan.json';Refuses {RenderTimingHostSelection $hostSource $s $data $temp};$s.recordPath=Join-Path $stage 'registry-timing-plan.json'
  $z=[pscustomobject]@{commit=$commit;nonce=$nonce;toolRoot=$tools;hostPath=(Join-Path $tools 'run.ps1');hostBytes=4L;hostSHA256=('a'*64)}
  $v=RenderTimingWrapperSelection $wrapper $z $temp;$null=Parse $v;Need ($v.Contains("nonce='"+$nonce+"'") -and -not $v.Contains('function SelectedTimingWrapper { return $null }'))
  $z.hostBytes=65537L;Refuses {RenderTimingWrapperSelection $wrapper $z $temp};$z.hostBytes=4L
  $z.hostPath='C:\Other\run.ps1';Refuses {RenderTimingWrapperSelection $wrapper $z $temp}
  $class=@($wrapperAst.FindAll({param($n)$n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Classify'},$false))
  Need ($class.Count -eq 1);. ([scriptblock]::Create($class[0].Extent.Text))
  $ok='HUB_PACKAGED_REGISTRY_TIMING_OK absent=true worker=retired-zero phases=unobserved installation=false'
  Need ((Classify $ok).code -eq 0)
  Need ((Classify 'HUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome=timeout phase=open-pending worker=retired-nonzero installation=false').code -eq 1)
  Need ((Classify 'HUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome=refused phase=unknown worker=retired-nonzero installation=false').code -eq 1)
  Need ((Classify 'HUB_PACKAGED_REGISTRY_TIMING_HOST_REFUSED phase=metadata-render').kind -ceq 'host-refused')
  Refuses {Classify ($ok+"`n")}
  Refuses {Classify ($ok+' ')}
  Refuses {Classify 'HUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome=timeout phase=unknown worker=retired-nonzero installation=false'}
  Refuses {Classify 'HUB_PACKAGED_REGISTRY_TIMING_REFUSED outcome=refused phase=entry worker=retired-nonzero installation=false'}
  Refuses {Classify 'HUB_PACKAGED_REGISTRY_TIMING_HOST_REFUSED phase=raw-secret'}
  [Console]::WriteLine('HUB_REGISTRY_TIMING_PURE_SOURCE_CONTROLS_OK effects=false')
}catch{[Console]::WriteLine('HUB_REGISTRY_TIMING_PURE_SOURCE_CONTROLS_REFUSED');exit 1}
