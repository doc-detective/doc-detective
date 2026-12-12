// Doc Detective's macOS app-recording helper (ADR 01282).
//
// `doc-detective record --app` builds this file with `swiftc -O` on first use and runs it as its
// own child process. It reports a user's clicks, typing, and three keys in one target, as JSON
// lines on stdout:
//
// - macOS apps: clicks are hit-tested with the Accessibility API
//   (`AXUIElementCopyElementAtPosition`). Typing comes from the focused field's value
//   (`AXObserver` focus and value notifications, plus a read before each reported key and when
//   focus leaves). Events outside the target app are dropped here, before they reach Node.
// - iOS simulators: clicks on the target device's Simulator window are reported raw, with the
//   device screen's frame, and Node hit-tests the XCUITest page source.
//
// What it reads, and what it never reads:
//
// - The event tap is listen-only. It reads mouse-down points and the virtual key codes of Return,
//   keypad Enter, Tab, and Escape. It never reads a key's characters, so typed text comes only
//   from a field's value.
// - A secure text field (subrole `AXSecureTextField`) is never read. Typing in one is reported as
//   `{"event":"input","password":true}` with no value.
//
// Commands on stdin, one JSON object per line:
//   {"command":"target","app":"com.apple.TextEdit"}                     a bundle id or .app path
//   {"command":"target","simulator":"iPhone 16","deviceSize":{"width":393,"height":852}}
//   {"command":"pause"}  {"command":"resume"}  {"command":"stop"}       EOF is stop.
//
// Events on stdout, one JSON object per line: ready, click, input, key, closed, simulator-click,
// and error. An `error` carries a `code` when the recorder has a message for it: accessibility,
// input-monitoring, no-display, or no-simulator-window. The helper exits 1 after an error.

import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

// MARK: - Output

let outputLock = NSLock()

/// A value JSONSerialization accepts: `nil` becomes null, at any depth.
func jsonable(_ value: Any?) -> Any {
    guard let value = value else { return NSNull() }
    if let dict = value as? [String: Any?] { return dict.mapValues { jsonable($0) } }
    if let dict = value as? [String: Any] { return dict.mapValues { jsonable($0) } }
    if case Optional<Any>.none = value { return NSNull() }
    return value
}

/// Writes one event as a JSON line and flushes, so Node sees it at once. `nil` values become null.
func emit(_ fields: [String: Any?]) {
    let object = jsonable(fields)
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes]),
          let line = String(data: data, encoding: .utf8) else { return }
    outputLock.lock()
    print(line)
    fflush(stdout)
    outputLock.unlock()
}

/// Reports why the helper can't record, then exits 1.
func fail(_ message: String, code: String? = nil) -> Never {
    var fields: [String: Any?] = ["event": "error", "message": message]
    if let code = code { fields["code"] = code }
    emit(fields)
    exit(1)
}

// MARK: - Accessibility reads

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

func stringAttribute(_ element: AXUIElement, _ name: String) -> String? {
    attribute(element, name) as? String
}

/// A string attribute, with an empty string as nil.
func nonEmpty(_ element: AXUIElement, _ name: String) -> String? {
    guard let s = stringAttribute(element, name), !s.isEmpty else { return nil }
    return s
}

func children(_ element: AXUIElement) -> [AXUIElement] {
    (attribute(element, kAXChildrenAttribute) as? [AXUIElement]) ?? []
}

func pid(of element: AXUIElement) -> pid_t? {
    var p: pid_t = 0
    return AXUIElementGetPid(element, &p) == .success ? p : nil
}

/// The element's frame in global display points (top-left origin, as tap points are).
func frame(_ element: AXUIElement) -> CGRect? {
    guard let pos = attribute(element, kAXPositionAttribute), CFGetTypeID(pos) == AXValueGetTypeID(),
          let size = attribute(element, kAXSizeAttribute), CFGetTypeID(size) == AXValueGetTypeID() else { return nil }
    var point = CGPoint.zero
    var extent = CGSize.zero
    guard AXValueGetValue(pos as! AXValue, .cgPoint, &point),
          AXValueGetValue(size as! AXValue, .cgSize, &extent) else { return nil }
    return CGRect(origin: point, size: extent)
}

func isSecure(_ element: AXUIElement) -> Bool {
    stringAttribute(element, kAXSubroleAttribute) == "AXSecureTextField"
}

/// The field's value, when it's a string. Never called for a secure field.
func readValue(_ element: AXUIElement) -> String? {
    attribute(element, kAXValueAttribute) as? String
}

/// AX roles as the XCUI element types Mac2 reports, so the element matches `inspect`'s tree.
let roleTypes: [String: String] = [
    "AXButton": "Button", "AXTextField": "TextField", "AXTextArea": "TextView",
    "AXStaticText": "StaticText", "AXCheckBox": "CheckBox", "AXRadioButton": "RadioButton",
    "AXPopUpButton": "PopUpButton", "AXComboBox": "ComboBox", "AXMenuItem": "MenuItem",
    "AXMenuBarItem": "MenuBarItem", "AXMenuButton": "MenuButton", "AXWindow": "Window",
    "AXGroup": "Group", "AXScrollArea": "ScrollView", "AXImage": "Image", "AXLink": "Link",
    "AXCell": "Cell", "AXRow": "TableRow", "AXTable": "Table", "AXOutline": "Outline",
    "AXSlider": "Slider", "AXTabGroup": "TabGroup", "AXToolbar": "Toolbar",
    "AXSearchField": "SearchField",
]

func xcuiType(role: String?, subrole: String?) -> String? {
    if subrole == "AXSecureTextField" { return "XCUIElementTypeSecureTextField" }
    if subrole == "AXSearchField" { return "XCUIElementTypeSearchField" }
    guard let role = role, !role.isEmpty else { return nil }
    if let mapped = roleTypes[role] { return "XCUIElementType" + mapped }
    return "XCUIElementType" + (role.hasPrefix("AX") ? String(role.dropFirst(2)) : role)
}

/// ADR 01271's tree shape, filled as `parsePageSource(xml, "mac")` fills it from Mac2.
func describe(_ element: AXUIElement?) -> [String: Any?]? {
    guard let element = element else { return nil }
    let subrole = stringAttribute(element, kAXSubroleAttribute)
    let secure = subrole == "AXSecureTextField"
    var text: String? = nil
    if !secure, let value = readValue(element), !value.isEmpty { text = value }
    var bounds: [String: Any]? = nil
    if let f = frame(element) {
        bounds = ["x": Int(f.origin.x.rounded()), "y": Int(f.origin.y.rounded()),
                  "width": Int(f.size.width.rounded()), "height": Int(f.size.height.rounded())]
    }
    return [
        "role": xcuiType(role: stringAttribute(element, kAXRoleAttribute), subrole: subrole),
        "name": nonEmpty(element, kAXTitleAttribute) ?? nonEmpty(element, kAXDescriptionAttribute),
        "text": text,
        "id": nonEmpty(element, kAXIdentifierAttribute),
        "bounds": bounds,
    ]
}

// MARK: - Recorder state

/// What to record, from the `target` command.
enum Target {
    case app(bundleId: String)
    case simulator(name: String, deviceWidth: Double, deviceHeight: Double)
}

let simulatorBundleId = "com.apple.iphonesimulator"
let systemWide = AXUIElementCreateSystemWide()

/// All Accessibility work and every event decision run here, in order. The event tap and the
/// AXObserver callbacks only enqueue, so a slow app never stalls the tap.
let work = DispatchQueue(label: "doc-detective.recorder.work")

// The fields below are touched only on `work`, except where noted.
var target: Target?
var paused = false
var targetPids = Set<pid_t>()                 // the target app's processes (macOS mode)
var observers: [pid_t: AXObserver] = [:]       // one per target process; set up on the main thread
var focused: AXUIElement?                      // the target's element that last took focus
var focusedSecure = false
var lastValue: String?                         // the focused field's last reported value
var focusLength: Int?                          // its length at focus, sent once as `before`
var eventTap: CFMachPort?                      // set once, before the tap's run loop starts

/// The field's length as JavaScript counts it, so `before` matches the value's `length` in Node.
func jsLength(_ s: String) -> Int { s.utf16.count }

// MARK: - Typing (macOS mode)

/// Focus moved to `element` in the target app.
func onFocus(_ element: AXUIElement) {
    if let current = focused, CFEqual(current, element) { return }   // a repeated notification
    if let previous = focused {
        catchUp()   // the field's text before focus moves on
        if let p = pid(of: previous), let observer = observers[p] {
            AXObserverRemoveNotification(observer, previous, kAXValueChangedNotification as CFString)
        }
    }
    focused = element
    focusedSecure = isSecure(element)
    lastValue = focusedSecure ? nil : readValue(element)
    // A secure field's value is never read, so its first input sends no `before`.
    focusLength = lastValue.map(jsLength)
    // Value changes are also watched on the app element; this catches fields that only notify
    // observers registered on themselves.
    if let p = pid(of: element), let observer = observers[p] {
        AXObserverAddNotification(observer, element, kAXValueChangedNotification as CFString, nil)
    }
}

/// The focused field changed.
func onChange(_ element: AXUIElement) {
    guard let current = focused, CFEqual(current, element) else { return }
    if focusedSecure {
        if !paused { emit(["event": "input", "password": true, "element": describe(element)]) }
        return
    }
    guard let value = readValue(element), value != lastValue else { return }   // both observers fire
    lastValue = value
    if paused { return }
    var event: [String: Any?] = ["event": "input", "value": value, "element": describe(element)]
    // The first input since focus carries the focus-time length, so replay clears a field that
    // held text. Later ones leave it to the recorder, which knows the last value.
    if let length = focusLength { event["before"] = length; focusLength = nil }
    emit(event)
}

/// Value notifications can be missed, so the value is also read before a reported key and when
/// focus leaves. Never for a secure field, whose value is never read.
func catchUp() {
    if let current = focused, !focusedSecure { onChange(current) }
}

// MARK: - Clicks

func onClick(at point: CGPoint) {
    if paused { return }
    switch target {
    case .app?: onAppClick(at: point)
    case let .simulator(name, width, height)?: onSimulatorClick(at: point, name: name, deviceWidth: width, deviceHeight: height)
    case nil: return
    }
}

func onAppClick(at point: CGPoint) {
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(systemWide, Float(point.x), Float(point.y), &hit) == .success,
          let element = hit, let p = pid(of: element), targetPids.contains(p) else { return }
    emit(["event": "click", "x": Int(point.x.rounded()), "y": Int(point.y.rounded()), "element": describe(element)])
}

/// The Simulator's window for the target device: its title is the device name, optionally
/// followed by " – <OS version>".
func isDeviceWindow(_ window: AXUIElement, name: String) -> Bool {
    guard let title = stringAttribute(window, kAXTitleAttribute) else { return false }
    return title == name || title.hasPrefix(name + " – ") || title.hasPrefix(name + " - ")
}

func simulatorPids() -> [pid_t] {
    NSRunningApplication.runningApplications(withBundleIdentifier: simulatorBundleId).map { $0.processIdentifier }
}

/// The window an element belongs to: its `AXWindow`, else the nearest `AXWindow` ancestor.
func window(of element: AXUIElement) -> AXUIElement? {
    if let w = attribute(element, kAXWindowAttribute), CFGetTypeID(w) == AXUIElementGetTypeID() {
        return (w as! AXUIElement)
    }
    var current: AXUIElement? = element
    for _ in 0..<32 {
        guard let e = current else { return nil }
        if stringAttribute(e, kAXRoleAttribute) == kAXWindowRole { return e }
        guard let parent = attribute(e, kAXParentAttribute), CFGetTypeID(parent) == AXUIElementGetTypeID() else { return nil }
        current = (parent as! AXUIElement)
    }
    return nil
}

/// The device screen's frame in the window: the largest descendant, a few levels deep, whose
/// aspect ratio is within 2% of the device's. Read on every click, since the window can move,
/// resize, or rotate.
func screenFrame(in window: AXUIElement, deviceWidth: Double, deviceHeight: Double) -> CGRect? {
    guard deviceWidth > 0, deviceHeight > 0 else { return nil }
    let ratio = deviceWidth / deviceHeight
    var best: CGRect?
    var level = [window]
    var visited = 0
    for _ in 0..<6 {
        var next: [AXUIElement] = []
        for element in level {
            for child in children(element) {
                visited += 1
                if visited > 2000 { return best }
                if let f = frame(child), f.width > 0, f.height > 0,
                   abs(Double(f.width / f.height) / ratio - 1) <= 0.02,
                   f.width * f.height > (best.map { $0.width * $0.height } ?? 0) {
                    best = f
                }
                next.append(child)
            }
        }
        if next.isEmpty { break }
        level = next
    }
    return best
}

func onSimulatorClick(at point: CGPoint, name: String, deviceWidth: Double, deviceHeight: Double) {
    var hit: AXUIElement?
    guard AXUIElementCopyElementAtPosition(systemWide, Float(point.x), Float(point.y), &hit) == .success,
          let element = hit, let p = pid(of: element), simulatorPids().contains(p),
          let w = window(of: element), isDeviceWindow(w, name: name),
          let screen = screenFrame(in: w, deviceWidth: deviceWidth, deviceHeight: deviceHeight),
          screen.contains(point) else { return }   // another window, the toolbar, or a bezel
    emit([
        "event": "simulator-click", "x": Double(point.x), "y": Double(point.y),
        "screen": ["x": Double(screen.origin.x), "y": Double(screen.origin.y),
                   "width": Double(screen.width), "height": Double(screen.height)],
    ])
}

// MARK: - Keys

/// Return, keypad Enter, Tab, and Escape, by virtual key code. No other key is ever read.
let keyNames: [Int64: String] = [36: "Enter", 76: "Enter", 48: "Tab", 53: "Escape"]

/// `receiver`: the process the key went to, from the event itself.
func onKey(_ key: String, receiver: pid_t) {
    if paused { return }
    switch target {
    case .app?:
        guard targetPids.contains(receiver) else { return }
        catchUp()   // the text the key submits, before the key
        emit(["event": "key", "key": key, "element": describe(focused)])
    case let .simulator(name, _, _)?:
        guard simulatorPids().contains(receiver),
              let w = attribute(AXUIElementCreateApplication(receiver), kAXFocusedWindowAttribute),
              CFGetTypeID(w) == AXUIElementGetTypeID(), isDeviceWindow(w as! AXUIElement, name: name) else { return }
        emit(["event": "key", "key": key, "element": nil])
    case nil:
        return
    }
}

// MARK: - Event tap

let tapCallback: CGEventTapCallBack = { _, type, event, _ in
    switch type {
    case .tapDisabledByTimeout, .tapDisabledByUserInput:
        // macOS disables the tap while Secure Event Input is on (a password field has focus), or
        // when it ran slow. Nothing is lost: typing comes from values, not keys.
        if let tap = eventTap { CGEvent.tapEnable(tap: tap, enable: true) }
    case .leftMouseDown, .rightMouseDown:
        let point = event.location
        work.async { onClick(at: point) }
    case .keyDown:
        guard event.getIntegerValueField(.keyboardEventAutorepeat) == 0,
              let key = keyNames[event.getIntegerValueField(.keyboardEventKeycode)] else { break }
        let receiver = pid_t(truncatingIfNeeded: event.getIntegerValueField(.eventTargetUnixProcessID))
        work.async { onKey(key, receiver: receiver) }
    default:
        break
    }
    return Unmanaged.passUnretained(event)
}

/// Installs the listen-only tap on its own thread and run loop. Returns once it's running.
func startEventTap() {
    let types: [CGEventType] = [.leftMouseDown, .rightMouseDown, .keyDown]
    let mask = types.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
    let started = DispatchSemaphore(value: 0)
    let thread = Thread {
        guard let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap,
                                          options: .listenOnly, eventsOfInterest: mask,
                                          callback: tapCallback, userInfo: nil) else {
            fail("Couldn't record: macOS refused the input listener. Input Monitoring permission isn't granted.",
                 code: "input-monitoring")
        }
        eventTap = tap
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        started.signal()
        CFRunLoopRun()
    }
    thread.name = "doc-detective.recorder.tap"
    thread.start()
    started.wait()
}

// MARK: - Target app (macOS mode)

let axCallback: AXObserverCallback = { _, element, notification, _ in
    let name = notification as String
    work.async {
        if name == kAXFocusedUIElementChangedNotification { onFocus(element) }
        else if name == kAXValueChangedNotification { onChange(element) }
    }
}

/// Watches one target process. Main thread: the observer's source joins the main run loop.
func observe(_ p: pid_t) {
    if observers[p] != nil { return }
    var created: AXObserver?
    guard AXObserverCreate(p, axCallback, &created) == .success, let observer = created else { return }
    let app = AXUIElementCreateApplication(p)
    AXUIElementSetMessagingTimeout(app, 2)
    AXObserverAddNotification(observer, app, kAXFocusedUIElementChangedNotification as CFString, nil)
    AXObserverAddNotification(observer, app, kAXValueChangedNotification as CFString, nil)
    CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .defaultMode)
    work.sync {
        observers[p] = observer
        targetPids.insert(p)
        // The field that has focus now: typing into it counts without a click first.
        if let f = attribute(app, kAXFocusedUIElementAttribute), CFGetTypeID(f) == AXUIElementGetTypeID() {
            onFocus(f as! AXUIElement)
        }
    }
}

/// Resolves a bundle id or .app path to the bundle id.
func bundleId(for app: String) -> String {
    if app.hasSuffix(".app") || app.hasSuffix(".app/") || app.contains("/") {
        guard let id = Bundle(path: app)?.bundleIdentifier else {
            fail("Couldn't read the bundle id of `\(app)`.")
        }
        return id
    }
    return app
}

/// Main thread.
func startApp(_ app: String) {
    let id = bundleId(for: app)
    work.sync { target = .app(bundleId: id) }
    for running in NSRunningApplication.runningApplications(withBundleIdentifier: id) {
        observe(running.processIdentifier)
    }
    let center = NSWorkspace.shared.notificationCenter
    center.addObserver(forName: NSWorkspace.didLaunchApplicationNotification, object: nil, queue: .main) { note in
        guard let launched = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              launched.bundleIdentifier == id else { return }
        observe(launched.processIdentifier)
    }
    center.addObserver(forName: NSWorkspace.didTerminateApplicationNotification, object: nil, queue: .main) { note in
        guard let ended = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication,
              ended.bundleIdentifier == id else { return }
        let p = ended.processIdentifier
        let others = NSRunningApplication.runningApplications(withBundleIdentifier: id)
            .filter { $0.processIdentifier != p && !$0.isTerminated }
        work.async {
            observers[p] = nil
            targetPids.remove(p)
            if others.isEmpty {
                // Flush typing a missed notification left unreported, as stop() does.
                catchUp()
                emit(["event": "closed"])
                exit(0)
            }
        }
    }
}

// MARK: - Target simulator (iOS mode)

func startSimulator(_ name: String, width: Double, height: Double) {
    let found = simulatorPids().contains { p in
        let windows = (attribute(AXUIElementCreateApplication(p), kAXWindowsAttribute) as? [AXUIElement]) ?? []
        return windows.contains { isDeviceWindow($0, name: name) }
    }
    if !found {
        fail("Couldn't find the Simulator window for `\(name)`.", code: "no-simulator-window")
    }
    work.sync { target = .simulator(name: name, deviceWidth: width, deviceHeight: height) }
}

// MARK: - Commands

/// Stops after the events already queued, with the focused field's last text.
func stop() {
    work.async {
        catchUp()
        exit(0)
    }
}

func handle(_ line: String) {
    guard let data = line.data(using: .utf8),
          let command = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let name = command["command"] as? String else { return }
    switch name {
    case "target":
        DispatchQueue.main.async {
            if work.sync(execute: { target != nil }) { return }   // sent once; a repeat is ignored
            if let app = command["app"] as? String {
                startApp(app)
            } else if let simulator = command["simulator"] as? String {
                let size = command["deviceSize"] as? [String: Any]
                let width = (size?["width"] as? NSNumber)?.doubleValue ?? 0
                let height = (size?["height"] as? NSNumber)?.doubleValue ?? 0
                startSimulator(simulator, width: width, height: height)
            } else {
                fail("Couldn't read the `target` command: it needs `app` or `simulator`.")
            }
            startEventTap()
            emit(["event": "ready"])
        }
    case "pause": work.async { paused = true }
    case "resume": work.async { paused = false }
    case "stop": stop()
    default: return
    }
}

// MARK: - Start

setvbuf(stdout, nil, _IOFBF, 1 << 16)   // emit() flushes once per event

// A logged-in GUI session is needed to see windows and input; plain SSH has none.
if CGSessionCopyCurrentDictionary() == nil {
    fail("Couldn't find a display.", code: "no-display")
}
// Grants go to the responsible process (the terminal or IDE that runs Doc Detective) and take
// effect only after it restarts, so the helper asks once and exits rather than waiting.
// Accessibility first: Mac2 needs it too.
if !AXIsProcessTrusted() {
    let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
    _ = AXIsProcessTrustedWithOptions(prompt)
    fail("Couldn't record: macOS Accessibility permission isn't granted.", code: "accessibility")
}
if !CGPreflightListenEventAccess() {
    _ = CGRequestListenEventAccess()
    fail("Couldn't record: macOS Input Monitoring permission isn't granted.", code: "input-monitoring")
}
AXUIElementSetMessagingTimeout(systemWide, 2)

let reader = Thread {
    while let line = readLine() { handle(line) }
    stop()   // EOF: the recorder went away or closed stdin
}
reader.name = "doc-detective.recorder.stdin"
reader.start()

CFRunLoopRun()
