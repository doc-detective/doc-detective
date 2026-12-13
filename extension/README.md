# Doc Detective Recorder extension

Records clicks and typing in a browser tab as a Doc Detective test. It's the successor to the
Doc Detective Companion extension, and it shares its recorder with `doc-detective inspect`
([ADR 01288](../adrs/01288-record-browser-interactions-into-a-test.md)).
`npm run build:extension` writes `generated/` from the compiled [src/recorder/](../src/recorder)
modules. That's the recorder, plus the Recorder page (`panel.html`, `host.js`, `editor.js`) that
the CLI also serves ([ADR 01270](../adrs/01270-recorder-editor-and-inspector.md)). Never edit the
generated files; change `src/recorder/`.

```bash
npm run build            # compiles src/recorder to dist/
npm run build:extension  # writes extension/generated/
```

Then load this folder as an unpacked extension (`chrome://extensions` → **Developer mode** →
**Load unpacked**). The toolbar button opens the Recorder in the side panel (the sidebar in
Firefox). **Start recording** and **Stop** record the current tab, its iframes, and the tabs it opens. **Pick an element** inspects
one whether or not you're recording. **Save** downloads `recording.spec.json`. Usage: [Record a test](https://doc-detective.com/docs/get-started/record-a-test).

| File | Role |
|---|---|
| `manifest.json` | Manifest V3. `background` sets both `service_worker` (Chrome 121+) and `scripts` (Firefox, Safari); each browser uses its own key and ignores the other. |
| `content.js` | Starts the shared recorder in every frame of the tabs being recorded. The top frame forwards the events, its iframes' included. |
| `background.js` | Opens the side panel, follows tabs the recorded tab opens, and keeps the recording (tabs, events, last pick) in session storage across page loads. |
| `panel.js` | The Recorder page's transport over extension messaging, plus the Start recording and Stop buttons. |
| `generated/panel.html` | The Recorder page, loaded in the side panel. |
