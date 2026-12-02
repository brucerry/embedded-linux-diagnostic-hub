param([Parameter(Mandatory)][ValidatePattern('^Hub-Test-[a-f0-9]{32}$')][string]$Title)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$form = [Windows.Forms.Form]::new()
$form.Text = $Title
$form.ShowInTaskbar = $false
$form.StartPosition = 'CenterScreen'
$form.Width = 300
$form.Height = 120
$limit = [Windows.Forms.Timer]::new()
$limit.Interval = 20000
$script:deadline = $false
$limit.Add_Tick({ $script:deadline = $true; $form.Close() })
try {
    $limit.Start()
    [Windows.Forms.Application]::Run($form)
    if ($script:deadline) { exit 2 }
    [Console]::Out.WriteLine('FIXTURE_CLOSED_NORMALLY')
    exit 0
} finally {
    $limit.Dispose()
    $form.Dispose()
}
