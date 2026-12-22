# Doc Detective's Windows app recorder (ADR 01272).
#
# Reports what the user does in the windows the recorder names, as JSON lines on stdout:
# clicks (low-level mouse hook, then UI Automation ElementFromPoint), field values after they
# change (UIA value-changed and text-changed events on the focused element, and a read before
# each reported key and when focus leaves), and Enter, Tab,
# and Escape (low-level keyboard hook). No other key is ever queued, so typed characters come
# only from the field's value. A password field's value is never read.
#
# Reads JSON-line commands on stdin: windows, pause, resume, stop. EOF is stop.
# Run with: powershell.exe -NoProfile -ExecutionPolicy Bypass -File windows-recorder.ps1
$ErrorActionPreference = 'Stop'

function Write-Fatal([string]$message) {
  $out = [Console]::OpenStandardOutput()
  $line = [ordered]@{ event = 'error'; message = $message } | ConvertTo-Json -Compress
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes($line + "`n")
  $out.Write($bytes, 0, $bytes.Length); $out.Flush()
  exit 1
}

try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Web.Extensions
  $refs = @([System.Windows.Automation.AutomationElement], [System.Windows.Automation.ControlType],
    [System.Windows.Point], [System.Web.Script.Serialization.JavaScriptSerializer]) |
    ForEach-Object { $_.Assembly.Location }
  Add-Type -ReferencedAssemblies $refs -TypeDefinition @'
using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;

public static class DocDetectiveWindowsRecorder {
  class Item { public string Kind; public int X, Y; public string Key; public long Fg; public AutomationElement El; public string Value; public Dictionary<string, object> Cmd; }

  static readonly BlockingCollection<Item> queue = new BlockingCollection<Item>();
  static readonly JavaScriptSerializer json = new JavaScriptSerializer();
  static StreamWriter stdout;
  static HashSet<long> windows = new HashSet<long>();
  static readonly HashSet<long> elevatedReported = new HashSet<long>();
  static bool paused, selfElevated;
  static AutomationElement focused;   // the surface element that last had focus, null before any did
  static string lastValue;
  static int? focusLength;   // the field's length when it took focus, sent once as `before`
  // Focus went to another app that came to the front. The field stays watched, but what changes
  // in it now isn't typing: it becomes the field's baseline until the user is back.
  static bool departed;
  static long Front() { return GetAncestor(GetForegroundWindow(), GA_ROOT).ToInt64(); }
  static AutomationPropertyChangedEventHandler valueHandler;
  static AutomationEventHandler textHandler;
  static AutomationFocusChangedEventHandler focusHandler;

  delegate IntPtr HookProc(int code, IntPtr w, IntPtr l);
  static HookProc mouseProc, keyProc;   // kept alive for the hooks' lifetime
  static uint hookThreadId;
  static string hookError;
  static readonly ManualResetEvent hooksReady = new ManualResetEvent(false);

  [StructLayout(LayoutKind.Sequential)] struct POINT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct MSLL { public POINT pt; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint m; public IntPtr w, l; public uint t; public POINT p; }

  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint tid);
  [DllImport("user32.dll")] static extern bool UnhookWindowsHookEx(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int c, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint t, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll")] static extern uint GetCurrentProcessId();
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr t, int cls, out int info, int len, out int retLen);

  static readonly IntPtr PerMonitorAwareV2 = new IntPtr(-4);
  const uint GA_ROOT = 2;

  public static int Run() {
    int code = 1;
    // A thread of our own, in the MTA, so UIA events never wait on PowerShell's STA thread.
    var t = new Thread(() => { code = Record(); });
    t.SetApartmentState(ApartmentState.MTA);
    t.Start();
    t.Join();
    return code;
  }

  static int Record() {
    // Physical pixels on every thread that touches points: hook points and UIA rectangles agree.
    SetThreadDpiAwarenessContext(PerMonitorAwareV2);
    stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    stdout.AutoFlush = true;
    stdout.NewLine = "\n";
    try {
      // No input desktop (a service session, or a locked screen): nothing to record. record.ts
      // matches this exact text (NO_DESKTOP in windows.ts).
      IntPtr desk = OpenInputDesktop(0, false, 0x0001 /* DESKTOP_READOBJECTS */);
      if (desk == IntPtr.Zero) { Emit(Obj("event", "error", "message", "Couldn't find an interactive desktop.")); return 1; }
      CloseDesktop(desk);
      selfElevated = IsElevated(GetCurrentProcessId()) == true;
      StartStdin();
      StartHooks();
      hooksReady.WaitOne();
      if (hookError != null) { Emit(Obj("event", "error", "message", hookError)); return 1; }
      valueHandler = (s, e) => queue.Add(new Item { Kind = "change", El = s as AutomationElement, Fg = Front() });
      textHandler = (s, e) => queue.Add(new Item { Kind = "change", El = s as AutomationElement, Fg = Front() });
      focusHandler = (s, e) => queue.Add(Focus(s as AutomationElement));
      Automation.AddAutomationFocusChangedEventHandler(focusHandler);
      try { queue.Add(Focus(AutomationElement.FocusedElement)); } catch (Exception) { }
      Emit(Obj("event", "ready"));
      Loop();
      return 0;
    } catch (Exception e) {
      Emit(Obj("event", "error", "message", "Couldn't keep watching the app: " + e.Message.TrimEnd('.') + "."));
      return 1;
    } finally {
      if (hookThreadId != 0) PostThreadMessage(hookThreadId, 0x0012 /* WM_QUIT */, IntPtr.Zero, IntPtr.Zero);
      try { Automation.RemoveAllEventHandlers(); } catch (Exception) { }
    }
  }

  static void Loop() {
    foreach (var it in queue.GetConsumingEnumerable()) {
      if (it.Kind == "stop") return;
      if (it.Kind == "cmd") { var stop = Command(it.Cmd); Trace(it, null); if (stop) return; continue; }
      string error = null;
      try {
        if (it.Kind == "click") OnClick(it.X, it.Y);
        else if (it.Kind == "key") OnKey(it.Key, it.Fg);
        else if (it.Kind == "focus") OnFocus(it.El, it.Value, it.Fg);
        else if (it.Kind == "change") OnChange(it.El, it.Fg);
      } catch (ElementNotAvailableException e) { error = e.GetType().Name;
      } catch (COMException e) { error = e.GetType().Name;
      } catch (InvalidOperationException e) { error = e.GetType().Name;
      }
      Trace(it, error);
    }
  }

  // Debugging aid, not a feature: with DOC_DETECTIVE_RECORDER_TRACE set, each queue item and the
  // state after it go out as a `trace` event, which `record --app` appends to that file.
  static readonly bool tracing = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DOC_DETECTIVE_RECORDER_TRACE"));
  static void Trace(Item it, string error) {
    if (!tracing) return;
    var d = Obj("event", "trace", "kind", it.Kind, "x", it.X, "y", it.Y, "key", it.Key, "eventValue", it.Value,
      "cmd", it.Cmd, "error", error, "paused", paused, "windows", new List<long>(windows), "focused", focused != null,
      "lastValue", lastValue, "focusLength", focusLength);
    try {
      if (it.El != null) { d["element"] = Describe(it.El); d["inSurface"] = InSurface(it.El); }
      if (focused != null) d["focusedElement"] = Describe(focused);
    } catch (Exception e) { d["traceError"] = e.GetType().Name; }
    Emit(d);
  }

  // Returns true on stop.
  static bool Command(Dictionary<string, object> cmd) {
    object name;
    if (cmd == null || !cmd.TryGetValue("command", out name)) return false;
    switch (name as string) {
      case "windows":
        var set = new HashSet<long>();
        object list;
        if (cmd.TryGetValue("handles", out list) && list is IEnumerable)
          foreach (var h in (IEnumerable)list) set.Add(Convert.ToInt64(h));
        windows = set;
        return false;
      // Test seam: handles a focus event for the window `handle` names, as a notification's web
      // content raises one on GitHub's Windows runner while the keyboard stays put.
      case "focus":
        object target;
        if (cmd.TryGetValue("handle", out target)) {
          try {
            var it = Focus(AutomationElement.FromHandle(new IntPtr(Convert.ToInt64(target))));
            OnFocus(it.El, it.Value, it.Fg);
          } catch (Exception) { }
        }
        return false;
      case "pause": paused = true; return false;
      case "resume": paused = false; return false;
      case "stop": return true;
    }
    return false;
  }

  static void OnClick(int x, int y) {
    if (paused) return;
    var p = new POINT { x = x, y = y };
    var root = GetAncestor(WindowFromPoint(p), GA_ROOT);
    // Outside the surface: dropped before any UIA call, so other apps are never read.
    if (!windows.Contains(root.ToInt64())) return;
    BackInSurface();
    if (!selfElevated) {
      uint pid;
      GetWindowThreadProcessId(root, out pid);
      if (IsElevated(pid) == true) {
        if (elevatedReported.Add(root.ToInt64())) {
          var title = new StringBuilder(512);
          GetWindowText(root, title, title.Capacity);
          Emit(Obj("event", "elevated", "window", title.ToString()));
        }
        return;
      }
    }
    var el = AutomationElement.FromPoint(new System.Windows.Point(x, y));
    Emit(Obj("event", "click", "x", x, "y", y, "element", Describe(el)));
  }

  static void OnKey(string key, long foreground) {
    if (paused) return;
    // A key that went to another app: dropped. `foreground` is the root window in front when the
    // key went down.
    if (!windows.Contains(foreground)) return;
    BackInSurface();
    // Queue order puts every earlier focus change before this key, so `focused` is the surface
    // element that last had focus when the key went down. Null before any did.
    if (focused == null) return;
    try { CatchUp(); } catch (Exception) { }   // the text the key submits, before the key
    Emit(Obj("event", "key", "key", key, "element", Describe(focused)));
  }

  // A focus change, with the field's value read now, on the event's thread. The queue can be
  // behind (a slow click lookup), and a value read when the item comes up can already hold
  // text typed since, which would then never count as typed. Outside the surface, or for a
  // password, nothing is read.
  static Item Focus(AutomationElement el) {
    string value = null;
    try { if (el != null && InSurface(el) && !el.Current.IsPassword) value = ReadValue(el); } catch (Exception) { }
    return new Item { Kind = "focus", El = el, Value = value, Fg = Front() };
  }

  // The user is back in the surface: what changed in the field while they were away is its
  // baseline, not typing.
  static void BackInSurface() {
    if (!departed) return;
    departed = false;
    try { if (focused != null && !focused.Current.IsPassword) lastValue = ReadValue(focused) ?? lastValue; } catch (Exception) { }
  }

  // `foreground` is the root window in front when focus changed.
  static void OnFocus(AutomationElement el, string value, long foreground) {
    // Windows can raise focus twice for one change. A repeat keeps the field's baseline, so
    // text typed since the first one still counts as typed.
    if (el != null && focused != null && Automation.Compare(el, focused)) return;
    // Focus outside the surface keeps the field watched. Other windows raise focus events while
    // the keyboard stays in the field (a notification's web content on GitHub's Windows runner),
    // and dropping the field there lost its typing. Keys outside the surface are dropped by the
    // foreground check in OnKey, and the field's own value is all that's read. When the other
    // app came to the front, the user left: the field's text so far counts, and later changes
    // don't (an app updating the field in the background).
    bool inSurface = false;
    try { inSurface = el != null && InSurface(el); } catch (Exception) { }
    if (!inSurface) {
      try { CatchUp(); } catch (Exception) { }
      if (!windows.Contains(foreground)) departed = true;
      return;
    }
    if (windows.Contains(foreground)) BackInSurface();
    if (focused != null) {
      try { CatchUp(); } catch (Exception) { }   // the field's text before focus moves on
      try {
        Automation.RemoveAutomationPropertyChangedEventHandler(focused, valueHandler);
        Automation.RemoveAutomationEventHandler(TextPattern.TextChangedEvent, focused, textHandler);
      } catch (Exception) { }
      focused = null;
    }
    focused = el;
    // Unread at the event: it came before the surface's windows were known, or the read failed.
    lastValue = el.Current.IsPassword ? null : value ?? ReadValue(el);
    // A password's value is never read, so its first input sends no `before`. Like the value the
    // recorder keeps, the length leaves out a trailing line break (Character Map's field has one).
    focusLength = lastValue == null ? (int?)null : lastValue.TrimEnd('\r', '\n').Length;
    Automation.AddAutomationPropertyChangedEventHandler(el, TreeScope.Element, valueHandler, ValuePattern.ValueProperty);
    Automation.AddAutomationEventHandler(TextPattern.TextChangedEvent, el, TreeScope.Element, textHandler);
  }

  // Value-changed and text-changed events can stop arriving for a field (seen on Character
  // Map's edit after a repeated focus event), so the value is also read where it matters
  // without them: before Enter, Tab, or Escape, and when focus leaves. Not for a password
  // field, whose value is never read, so there's nothing to compare.
  static void CatchUp() {
    if (focused != null && !focused.Current.IsPassword) OnChange(focused, 0);
  }

  // `foreground` is the root window in front when the field changed; 0 when unknown.
  static void OnChange(AutomationElement el, long foreground) {
    if (el == null || focused == null || !Automation.Compare(el, focused)) return;
    // A change while the surface is in front: the user is back (typing after Alt+Tab).
    if (foreground != 0 && windows.Contains(foreground)) departed = false;
    if (el.Current.IsPassword) {
      if (!paused && !departed) Emit(Obj("event", "input", "password", true, "element", Describe(el)));
      return;
    }
    var value = ReadValue(el);
    if (value == null || value == lastValue) return;   // value-changed and text-changed both fire
    lastValue = value;
    if (paused || departed) return;
    // The first input since focus carries the focus-time length, so replay clears a field
    // that held text; later ones leave it to the recorder, which knows the last value.
    var e = Obj("event", "input", "value", value, "element", Describe(el));
    if (focusLength != null) { e["before"] = focusLength.Value; focusLength = null; }
    Emit(e);
  }

  static bool InSurface(AutomationElement el) {
    var walker = TreeWalker.RawViewWalker;
    for (var e = el; e != null; e = walker.GetParent(e)) {
      int h = e.Current.NativeWindowHandle;
      if (h != 0) return windows.Contains(GetAncestor(new IntPtr(h), GA_ROOT).ToInt64());
    }
    return false;
  }

  static Dictionary<string, object> Describe(AutomationElement el) {
    if (el == null) return null;
    var c = el.Current;
    string name = Blank(c.Name);
    string text = null;
    if (!c.IsPassword) {
      object p;
      if (el.TryGetCurrentPattern(ValuePattern.Pattern, out p)) text = Blank(((ValuePattern)p).Current.Value);
      if (text == null) text = name;
    }
    var r = c.BoundingRectangle;
    object bounds = null;
    if (!r.IsEmpty && !double.IsInfinity(r.Width) && !double.IsInfinity(r.Height))
      bounds = Obj("x", (int)Math.Round(r.X), "y", (int)Math.Round(r.Y),
                   "width", (int)Math.Round(r.Width), "height", (int)Math.Round(r.Height));
    string role = c.ControlType == null ? null : c.ControlType.ProgrammaticName.Replace("ControlType.", "");
    return Obj("role", role, "name", name, "text", text, "id", Blank(c.AutomationId), "bounds", bounds);
  }

  // The field's value: ValuePattern, else the document text. Null when it has neither.
  static string ReadValue(AutomationElement el) {
    object p;
    if (el.TryGetCurrentPattern(ValuePattern.Pattern, out p)) return ((ValuePattern)p).Current.Value;
    if (el.TryGetCurrentPattern(TextPattern.Pattern, out p)) return ((TextPattern)p).DocumentRange.GetText(-1);
    return null;
  }

  // ponytail: a token we can't open counts as elevated. Other users' and SYSTEM processes land
  // here too, and they can't be read either, so the message still fits.
  static bool? IsElevated(uint pid) {
    IntPtr proc = OpenProcess(0x1000 /* QUERY_LIMITED_INFORMATION */, false, pid);
    if (proc == IntPtr.Zero) return null;
    try {
      IntPtr token;
      if (!OpenProcessToken(proc, 0x0008 /* TOKEN_QUERY */, out token)) return true;
      try {
        int elevated, len;
        if (!GetTokenInformation(token, 20 /* TokenElevation */, out elevated, 4, out len)) return null;
        return elevated != 0;
      } finally { CloseHandle(token); }
    } finally { CloseHandle(proc); }
  }

  static void StartHooks() {
    var t = new Thread(() => {
      SetThreadDpiAwarenessContext(PerMonitorAwareV2);
      hookThreadId = GetCurrentThreadId();
      // The callbacks only queue. UIA work happens on the recorder thread, because Windows
      // removes a low-level hook whose callback runs past LowLevelHooksTimeout.
      mouseProc = (c, w, l) => {
        if (c >= 0 && (int)w == 0x0201 /* WM_LBUTTONDOWN */) {
          var m = (MSLL)Marshal.PtrToStructure(l, typeof(MSLL));
          queue.Add(new Item { Kind = "click", X = m.pt.x, Y = m.pt.y });
        }
        return CallNextHookEx(IntPtr.Zero, c, w, l);
      };
      keyProc = (c, w, l) => {
        if (c >= 0 && ((int)w == 0x0100 || (int)w == 0x0104) /* WM_KEYDOWN, WM_SYSKEYDOWN */) {
          int vk = Marshal.ReadInt32(l);
          string key = vk == 0x0D ? "Enter" : vk == 0x09 ? "Tab" : vk == 0x1B ? "Escape" : null;
          if (key != null) queue.Add(new Item { Kind = "key", Key = key, Fg = GetAncestor(GetForegroundWindow(), GA_ROOT).ToInt64() });
        }
        return CallNextHookEx(IntPtr.Zero, c, w, l);
      };
      var mod = GetModuleHandle(null);
      var mouse = SetWindowsHookEx(14 /* WH_MOUSE_LL */, mouseProc, mod, 0);
      if (mouse == IntPtr.Zero) { hookError = "Couldn't install the mouse hook."; hooksReady.Set(); return; }
      var keys = SetWindowsHookEx(13 /* WH_KEYBOARD_LL */, keyProc, mod, 0);
      if (keys == IntPtr.Zero) {
        UnhookWindowsHookEx(mouse);
        hookError = "Couldn't install the keyboard hook.";
        hooksReady.Set();
        return;
      }
      hooksReady.Set();
      MSG msg;
      while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { }
      UnhookWindowsHookEx(mouse);
      UnhookWindowsHookEx(keys);
    });
    t.IsBackground = true;
    t.Start();
  }

  static void StartStdin() {
    var t = new Thread(() => {
      try {
        var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        string line;
        while ((line = reader.ReadLine()) != null) {
          if (line.Trim().Length == 0) continue;
          try { queue.Add(new Item { Kind = "cmd", Cmd = json.Deserialize<Dictionary<string, object>>(line) }); }
          catch (ArgumentException) { }
          catch (InvalidOperationException) { }
        }
      } catch (IOException) { }
      queue.Add(new Item { Kind = "stop" });
    });
    t.IsBackground = true;
    t.Start();
  }

  static string Blank(string s) { return string.IsNullOrEmpty(s) ? null : s; }

  static Dictionary<string, object> Obj(params object[] kv) {
    var d = new Dictionary<string, object>();
    for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
    return d;
  }

  static readonly object writeLock = new object();
  static void Emit(Dictionary<string, object> ev) {
    lock (writeLock) stdout.WriteLine(json.Serialize(ev));
  }
}
'@
} catch {
  Write-Fatal "Couldn't compile the app recorder."
}

exit [DocDetectiveWindowsRecorder]::Run()
