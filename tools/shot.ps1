param([string]$Out, [string]$Title = "Ethic Browser", [int]$ProcId = 0)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W { [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
public struct RECT { public int L,T,R,B; } }
"@
if ($ProcId) { $p = Get-Process -Id $ProcId } else { $p = Get-Process | ? { param([string]$Out, [string]$Title = "Ethic Browser", [int]$ProcId = 0)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W { [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
public struct RECT { public int L,T,R,B; } }
"@
if ($ProcId) { $p = Get-Process -Id $ProcId } else { $p = Get-Process | ? { $p = Get-Process | ? { $_.MainWindowTitle -like "*$Title*" -and $_.MainWindowHandle -ne 0 } | select -First 1.MainWindowTitle -like "*$Title*" -and $p = Get-Process | ? { $_.MainWindowTitle -like "*$Title*" -and $_.MainWindowHandle -ne 0 } | select -First 1.MainWindowHandle -ne 0 } | select -First 1 }
if (-not $p) { "no window"; exit 1 }
$h = $p.MainWindowHandle

$r = New-Object W+RECT; [W]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.R - $r.L; $hh = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap $w, $hh
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc(); [W]::PrintWindow($h, $hdc, 2) | Out-Null; $g.ReleaseHdc($hdc)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); "saved $w x $hh : $($p.MainWindowTitle)"
.MainWindowTitle -like "*$Title*" -and param([string]$Out, [string]$Title = "Ethic Browser", [int]$ProcId = 0)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W { [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
public struct RECT { public int L,T,R,B; } }
"@
if ($ProcId) { $p = Get-Process -Id $ProcId } else { $p = Get-Process | ? { $p = Get-Process | ? { $_.MainWindowTitle -like "*$Title*" -and $_.MainWindowHandle -ne 0 } | select -First 1.MainWindowTitle -like "*$Title*" -and $p = Get-Process | ? { $_.MainWindowTitle -like "*$Title*" -and $_.MainWindowHandle -ne 0 } | select -First 1.MainWindowHandle -ne 0 } | select -First 1 }
if (-not $p) { "no window"; exit 1 }
$h = $p.MainWindowHandle

$r = New-Object W+RECT; [W]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.R - $r.L; $hh = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap $w, $hh
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc(); [W]::PrintWindow($h, $hdc, 2) | Out-Null; $g.ReleaseHdc($hdc)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); "saved $w x $hh : $($p.MainWindowTitle)"
.MainWindowHandle -ne 0 } | select -First 1 }
if (-not $p) { "no window"; exit 1 }
$h = $p.MainWindowHandle

$r = New-Object W+RECT; [W]::GetWindowRect($h, [ref]$r) | Out-Null
$w = $r.R - $r.L; $hh = $r.B - $r.T
$bmp = New-Object System.Drawing.Bitmap $w, $hh
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc(); [W]::PrintWindow($h, $hdc, 2) | Out-Null; $g.ReleaseHdc($hdc)
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); "saved $w x $hh : $($p.MainWindowTitle)"

