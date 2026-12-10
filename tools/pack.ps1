param([string]$Version = "1.0.0")
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot)
$log = "pack.log"; "start $(Get-Date)" | Set-Content $log
New-Item -ItemType Directory installer\payload -Force | Out-Null
Remove-Item installer\payload\* -Force -ErrorAction SilentlyContinue
Push-Location dist\win-unpacked
& "$env:SystemRoot\System32\tar.exe" -a -cf ..\..\installer\payload\payload.zip *
Pop-Location
$n = (& "$env:SystemRoot\System32\tar.exe" -tf installer\payload\payload.zip | Measure-Object).Count
$sz = (Get-ChildItem dist\win-unpacked -Recurse -File | Measure-Object Length -Sum).Sum
"{""version"":""$Version"",""entries"":$n,""size"":$sz}" | Set-Content installer\payload\payload.json -Encoding ascii
"payload done $n $sz" | Add-Content $log
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
cmd /c "node_modules\.bin\electron-builder --win portable --projectDir installer > installer-build.log 2>&1"
$f = Get-Item "installer\out\Ethic Browser Setup.exe"
"installer done $($f.Length) $($f.LastWriteTime)" | Add-Content $log
"DONE" | Add-Content $log
