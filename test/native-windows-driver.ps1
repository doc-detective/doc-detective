# Test driver for test/native-windows.test.js (ADR 01272). Not shipped.
#   start <charmap.exe>  Starts two Character Maps, keeps them on top, and prints their PIDs,
#                        handles, and the points to click. `ok` is false when a point isn't on
#                        the expected window.
#   act <json>           Clicks Select and the field in the first, raises the field's focus event
#                        again (Windows can send it twice), types "abc", presses Enter, then
#                        clicks the second. Each click is checked with WindowFromPoint first,
#                        so input never lands in another app. Optional fields in <json>:
#                        `ack`, a file to wait for (up to 10 s) before typing, and `bg`, text
#                        to set in the first's field after the second is in front.
param([string]$Mode, [string]$Arg)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Drv {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  [DllImport("user32.dll")] public static extern void NotifyWinEvent(uint ev, IntPtr h, int obj, int child);
  public static long RootAt(int x, int y) { var p = new POINT { x = x, y = y }; return GetAncestor(WindowFromPoint(p), 2).ToInt64(); }
}
'@
[Drv]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
$A = [System.Windows.Automation.AutomationElement]
function Now { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function Center($el) { $r = $el.Current.BoundingRectangle; @{ x = [int]($r.X + $r.Width / 2); y = [int]($r.Y + $r.Height / 2) } }
function Find($hwnd, $id) {
  $win = $A::FromHandle([IntPtr]$hwnd)
  $win.FindFirst([System.Windows.Automation.TreeScope]::Descendants,
    [System.Windows.Automation.PropertyCondition]::new($A::AutomationIdProperty, $id))
}

if ($Mode -eq 'start') {
  $procs = 1..2 | ForEach-Object { Start-Process $Arg -PassThru }
  $hwnds = foreach ($p in $procs) {
    # A slow CI runner can take over 10 s to show Character Map.
    for ($i = 0; $i -lt 150 -and $p.MainWindowHandle -eq 0; $i++) { Start-Sleep -Milliseconds 200; $p.Refresh() }
    if ($p.MainWindowHandle -eq 0) { throw "Character Map (PID $($p.Id)) showed no window within 30 s." }
    $p.MainWindowHandle.ToInt64()
  }
  $topmost = [IntPtr](-1)
  [Drv]::SetWindowPos([IntPtr]$hwnds[0], $topmost, 0, 0, 0, 0, 3) | Out-Null
  $ra = New-Object Drv+RECT; [Drv]::GetWindowRect([IntPtr]$hwnds[0], [ref]$ra) | Out-Null
  $rb = New-Object Drv+RECT; [Drv]::GetWindowRect([IntPtr]$hwnds[1], [ref]$rb) | Out-Null
  $wb = $rb.right - $rb.left
  $x = if ($ra.right + 20 + $wb -le [Drv]::GetSystemMetrics(0)) { $ra.right + 20 } else { [Math]::Max(0, $ra.left - 20 - $wb) }
  [Drv]::SetWindowPos([IntPtr]$hwnds[1], $topmost, $x, $ra.top, 0, 0, 1) | Out-Null   # SWP_NOSIZE
  Start-Sleep -Milliseconds 300
  [Drv]::GetWindowRect([IntPtr]$hwnds[1], [ref]$rb) | Out-Null
  $select = Center (Find $hwnds[0] '103')
  $edit = Center (Find $hwnds[0] '104')
  $outside = @{ x = [int](($rb.left + $rb.right) / 2); y = $rb.top + 15 }
  $ok = ([Drv]::RootAt($select.x, $select.y) -eq $hwnds[0]) -and ([Drv]::RootAt($edit.x, $edit.y) -eq $hwnds[0]) -and
    ([Drv]::RootAt($outside.x, $outside.y) -eq $hwnds[1])
  @{ ok = $ok; pidA = $procs[0].Id; pidB = $procs[1].Id; hwndA = $hwnds[0]; hwndB = $hwnds[1]
     select = $select; edit = $edit; outside = $outside } | ConvertTo-Json -Compress
  exit 0
}

if ($Mode -eq 'act') {
  $s = $Arg | ConvertFrom-Json
  $out = [ordered]@{}
  function Click($pt, $hwnd, $name) {
    if ([Drv]::RootAt($pt.x, $pt.y) -ne $hwnd) { $out[$name] = $null; return $false }
    [Drv]::SetCursorPos($pt.x, $pt.y) | Out-Null
    $out[$name] = Now
    [Drv]::mouse_event(0x2, 0, 0, 0, [IntPtr]::Zero); [Drv]::mouse_event(0x4, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 400
    return $true
  }
  Click $s.select $s.hwndA 'selectAt' | Out-Null
  Click $s.edit $s.hwndA 'editAt' | Out-Null
  # EVENT_OBJECT_FOCUS on the field again: Windows can raise it twice for one focus change.
  [Drv]::NotifyWinEvent(0x8005, [IntPtr](Find $s.hwndA '104').Current.NativeWindowHandle, -4, 0)
  Start-Sleep -Milliseconds 300
  if ($s.ack) {
    for ($i = 0; $i -lt 100 -and -not (Test-Path $s.ack); $i++) { Start-Sleep -Milliseconds 100 }
    $out.acked = Test-Path $s.ack
  }
  # Select put the chosen character in the field, so it holds text before the typing.
  $out.prefill = (Find $s.hwndA '104').GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
  # Type only while Character Map is in front, so keys can't reach another window.
  $out.foreground = [Drv]::GetAncestor([Drv]::GetForegroundWindow(), 2).ToInt64() -eq $s.hwndA
  if ($out.foreground) {
    $out.typeAt = Now
    foreach ($vk in 0x41, 0x42, 0x43) { [Drv]::keybd_event($vk, 0, 0, [IntPtr]::Zero); [Drv]::keybd_event($vk, 0, 2, [IntPtr]::Zero) }
    Start-Sleep -Milliseconds 300
    $out.enterAt = Now
    [Drv]::keybd_event(0x0D, 0, 0, [IntPtr]::Zero); [Drv]::keybd_event(0x0D, 0, 2, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 300
  }
  $field = Find $s.hwndA '104'
  $out.value = $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).Current.Value
  $out.outsideClicked = Click $s.outside $s.hwndB 'outsideAt'
  if ($s.bg) {
    # The field changes while another window is in front: not typing.
    $out.bgForeground = [Drv]::GetAncestor([Drv]::GetForegroundWindow(), 2).ToInt64() -eq $s.hwndB
    $out.bgAt = Now
    $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($s.bg)
    Start-Sleep -Milliseconds 500
  }
  $out | ConvertTo-Json -Compress
  exit 0
}
throw "Unknown mode $Mode"
