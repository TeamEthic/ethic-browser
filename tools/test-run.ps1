param([switch]$Stop, [string]$Prof = "ethic-test-profile")
Get-CimInstance Win32_Process -Filter "name='electron.exe'" | ? { $_.CommandLine -like '*9334*' } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if ($Stop) { return }
$root = Split-Path $PSScriptRoot
$env:ETHIC_PROFILE = "$env:TEMP\$Prof"; $env:ETHIC_AUTOTEST = '1'; $env:ETHIC_HIDDEN = '1'; $env:ETHIC_NO_UPDATE = '1'
$p = Start-Process "$root\node_modules\electron\dist\electron.exe" -ArgumentList ".","--remote-debugging-port=9334" -WorkingDirectory $root -PassThru -RedirectStandardOutput "$root\test.log" -RedirectStandardError "$root\test.err" -WindowStyle Hidden
"started $($p.Id)"

