# Drives the Character Map that `inspect --app` started, for cli/record-app.cjs (ADR 01272).
#   act <sinceMs>   Finds the newest Character Map started after <sinceMs> (Unix ms), keeps it on
#                   top, clicks Select and the "Characters to copy" field, types "abc", and presses
#                   Enter. Every click is checked with WindowFromPoint first, and keys go only while
#                   that window is in front, so input never lands in another app. Prints JSON.
param([string]$Mode, [string]$Arg)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Drv {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  public static long RootAt(int x, int y) { var p = new POINT { x = x, y = y }; return GetAncestor(WindowFromPoint(p), 2).ToInt64(); }
}
'@
[Drv]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
$A = [System.Windows.Automation.AutomationElement]
function Center($el) { $r = $el.Current.BoundingRectangle; @{ x = [int]($r.X + $r.Width / 2); y = [int]($r.Y + $r.Height / 2) } }
function Find($hwnd, $id) {
  # A runner notification can take the foreground and make UI Automation throw
  # ElementNotAvailableException for a moment. Raise the window and retry for up to 20 s.
  for ($i = 0; ; $i++) {
    try {
      return $A::FromHandle([IntPtr]$hwnd).FindFirst([System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.PropertyCondition]::new($A::AutomationIdProperty, $id))
    } catch [System.Windows.Automation.ElementNotAvailableException] {
      if ($i -ge 40) { throw }
      [Drv]::SetWindowPos([IntPtr]$hwnd, [IntPtr](-1), 0, 0, 0, 0, 3) | Out-Null
      [Drv]::SetForegroundWindow([IntPtr]$hwnd) | Out-Null
      Start-Sleep -Milliseconds 500
    }
  }
}

if ($Mode -ne 'act') { throw "Unknown mode $Mode" }
$since = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$Arg).LocalDateTime
$proc = Get-Process charmap -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -gt $since -and $_.MainWindowHandle -ne 0 } |
  Sort-Object StartTime | Select-Object -Last 1
if (-not $proc) { @{ ok = $false; reason = 'no Character Map started by the recording' } | ConvertTo-Json -Compress; exit 0 }
$hwnd = $proc.MainWindowHandle.ToInt64()
[Drv]::SetWindowPos([IntPtr]$hwnd, [IntPtr](-1), 0, 0, 0, 0, 3) | Out-Null   # topmost, no move or size
[Drv]::SetForegroundWindow([IntPtr]$hwnd) | Out-Null
Start-Sleep -Milliseconds 500
$out = [ordered]@{ ok = $true; pid = $proc.Id }
function Click($pt, $name) {
  # A notification can cover the window on a CI runner, then go away. Raise the window and retry
  # for up to 20 s before giving up, so input never lands in another app.
  for ($i = 0; $i -lt 40 -and [Drv]::RootAt($pt.x, $pt.y) -ne $hwnd; $i++) {
    [Drv]::SetWindowPos([IntPtr]$hwnd, [IntPtr](-1), 0, 0, 0, 0, 3) | Out-Null
    [Drv]::SetForegroundWindow([IntPtr]$hwnd) | Out-Null
    Start-Sleep -Milliseconds 500
  }
  if ([Drv]::RootAt($pt.x, $pt.y) -ne $hwnd) { $out[$name] = $false; $out.ok = $false; return }
  [Drv]::SetCursorPos($pt.x, $pt.y) | Out-Null
  [Drv]::mouse_event(0x2, 0, 0, 0, [IntPtr]::Zero); [Drv]::mouse_event(0x4, 0, 0, 0, [IntPtr]::Zero)
  $out[$name] = $true
  Start-Sleep -Milliseconds 700
}
Click (Center (Find $hwnd '103')) 'select'
Click (Center (Find $hwnd '104')) 'field'
$out.foreground = [Drv]::GetAncestor([Drv]::GetForegroundWindow(), 2).ToInt64() -eq $hwnd
if ($out.ok -and $out.foreground) {
  foreach ($vk in 0x41, 0x42, 0x43) { [Drv]::keybd_event($vk, 0, 0, [IntPtr]::Zero); [Drv]::keybd_event($vk, 0, 2, [IntPtr]::Zero); Start-Sleep -Milliseconds 80 }
  Start-Sleep -Milliseconds 500
  [Drv]::keybd_event(0x0D, 0, 0, [IntPtr]::Zero); [Drv]::keybd_event(0x0D, 0, 2, [IntPtr]::Zero)
  Start-Sleep -Milliseconds 500
} else { $out.ok = $false }
$out.value = (Find $hwnd '104').GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
$out | ConvertTo-Json -Compress
