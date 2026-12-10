param([string]$Exe = "", [string]$Prof = "ethic-clean")
Get-CimInstance Win32_Process | ? { $_.CommandLine -like '*9335*' -and ($_.Name -eq 'electron.exe') } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if ($Exe -eq 'stop') { return }
$root = Split-Path $PSScriptRoot
$pd = "$env:TEMP\$Prof"; Remove-Item $pd -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory $pd | Out-Null
'{"firstRunDone":true,"restoreTabs":false}' | Set-Content "$pd\settings.json" -Encoding ascii
$env:ETHIC_PROFILE = $pd; $env:ETHIC_AUTOTEST = '1'; $env:ETHIC_HIDDEN = '1'; $env:ETHIC_NO_UPDATE = '1'
if (!$Exe) { $Exe = "$root\node_modules\electron\dist\electron.exe" }
$p = Start-Process $Exe -ArgumentList "`"$root`"","--remote-debugging-port=9335" -WorkingDirectory $root -PassThru -RedirectStandardOutput "$root\clean.log" -RedirectStandardError "$root\clean.err" -WindowStyle Hidden
"started $($p.Id)"
