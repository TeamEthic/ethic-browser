Set-Location (Split-Path $PSScriptRoot)
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
"build dir $(Get-Date)" | Set-Content build-all.log
Remove-Item dist\win-unpacked -Recurse -Force -ErrorAction SilentlyContinue
cmd /c "node_modules\.bin\electron-builder --win dir > build-dir.log 2>&1"
"dir done $(Test-Path 'dist\win-unpacked\Ethic Browser.exe')" | Add-Content build-all.log
& "$PSScriptRoot\pack.ps1"
'ALL DONE' | Add-Content build-all.log
