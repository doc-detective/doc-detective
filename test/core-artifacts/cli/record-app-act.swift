// Acts in an app for the macOS and iOS `inspect --app` fixtures (ADR 01282), the
// way cli/record-app.ps1 acts in Character Map on Windows. Posts real mouse and
// keyboard events, so the recorder's event tap sees them as a user's.
//
//   swift record-app-act.swift textedit <text>
//     Clicks TextEdit's text view and types <text>; a line break in it presses Return.
//   swift record-app-act.swift simulator <device name> <device width> <device height> <x> <y>
//     Taps the device point (x, y) on that device's Simulator window.
//
// Prints one JSON line: {"ok":true} or {"ok":false,"message":"..."}. Needs the
// same Accessibility and Input Monitoring grants the recorder needs.
import AppKit
import ApplicationServices
import CoreGraphics

func finish(_ ok: Bool, _ message: String = "") -> Never {
  let line = ok ? "{\"ok\":true}" : "{\"ok\":false,\"message\":\"\(message.replacingOccurrences(of: "\"", with: "'"))\"}"
  print(line)
  exit(ok ? 0 : 1)
}

func attr(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func frame(_ element: AXUIElement) -> CGRect? {
  guard let p = attr(element, kAXPositionAttribute), let s = attr(element, kAXSizeAttribute) else { return nil }
  var point = CGPoint.zero
  var size = CGSize.zero
  AXValueGetValue(p as! AXValue, .cgPoint, &point)
  AXValueGetValue(s as! AXValue, .cgSize, &size)
  return CGRect(origin: point, size: size)
}

func children(_ element: AXUIElement) -> [AXUIElement] {
  (attr(element, kAXChildrenAttribute) as? [AXUIElement]) ?? []
}

func click(_ point: CGPoint) {
  for type in [CGEventType.leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: .left)?.post(tap: .cghidEventTap)
    usleep(50_000)
  }
}

// A line feed (U+000A) in the text posts Return (virtual key 36), which the recorder's tap reads by key code.
func type(_ text: String) {
  for ch in text.utf16 {
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: nil, virtualKey: ch == 10 ? 36 : 0, keyDown: down)
      var unit = ch == 10 ? 13 : ch
      event?.keyboardSetUnicodeString(stringLength: 1, unicodeString: &unit)
      event?.post(tap: .cghidEventTap)
      usleep(30_000)
    }
  }
}

func app(_ bundle: String) -> AXUIElement? {
  guard let running = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).first else { return nil }
  running.activate()
  usleep(500_000)
  return AXUIElementCreateApplication(running.processIdentifier)
}

func find(_ element: AXUIElement, depth: Int, where test: (AXUIElement) -> Bool) -> AXUIElement? {
  if test(element) { return element }
  if depth == 0 { return nil }
  for child in children(element) {
    if let found = find(child, depth: depth - 1, where: test) { return found }
  }
  return nil
}

let args = CommandLine.arguments
guard AXIsProcessTrusted() else { finish(false, "Accessibility isn't granted.") }

switch args.count > 1 ? args[1] : "" {
case "textedit":
  guard let textedit = app("com.apple.TextEdit") else { finish(false, "TextEdit isn't running.") }
  guard let area = find(textedit, depth: 8, where: { (attr($0, kAXRoleAttribute) as? String) == "AXTextArea" }),
        let box = frame(area)
  else { finish(false, "Couldn't find TextEdit's text view.") }
  click(CGPoint(x: box.midX, y: box.minY + min(40, box.height / 2)))
  usleep(300_000)
  type(args.count > 2 ? args[2] : "Hello")
  finish(true)

case "simulator":
  guard args.count == 7, let w = Double(args[3]), let h = Double(args[4]), let x = Double(args[5]), let y = Double(args[6])
  else { finish(false, "Usage: simulator <device> <width> <height> <x> <y>.") }
  let name = args[2]
  guard let simulator = app("com.apple.iphonesimulator") else { finish(false, "Simulator isn't running.") }
  let windows = (attr(simulator, kAXWindowsAttribute) as? [AXUIElement]) ?? []
  guard let window = windows.first(where: {
    let title = (attr($0, kAXTitleAttribute) as? String) ?? ""
    return title == name || title.hasPrefix(name + " – ") || title.hasPrefix(name + " - ")
  }) else { finish(false, "No Simulator window for \(name).") }
  // The device screen: the largest descendant with the device's aspect ratio, as the recorder finds it.
  var best: CGRect?
  func walk(_ e: AXUIElement, _ depth: Int) {
    if let f = frame(e), f.width > 0, f.height > 0, abs(f.width / f.height - w / h) / (w / h) <= 0.02,
       best == nil || f.width * f.height > best!.width * best!.height {
      best = f
    }
    if depth > 0 { for c in children(e) { walk(c, depth - 1) } }
  }
  walk(window, 6)
  guard let screen = best else { finish(false, "Couldn't find the device screen in the Simulator window.") }
  click(CGPoint(x: screen.minX + x * screen.width / w, y: screen.minY + y * screen.height / h))
  finish(true)

default:
  finish(false, "Unknown case. Cases: textedit, simulator.")
}
