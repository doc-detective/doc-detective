# Doc Detective Recorder extension

Records clicks and typing in a browser tab as a Doc Detective test. It's the successor to the
Doc Detective Companion extension, and it shares its recorder with `doc-detective record`
([ADR 01269](../adrs/01269-record-browser-interactions-into-a-test.md)):
`npm run build:extension` writes `generated/recorder.js` from the compiled
[src/recorder/](../src/recorder) modules. Never edit the generated file; change `src/recorder/`.

```bash
npm run build            # compiles src/recorder to dist/
npm run build:extension  # writes extension/generated/recorder.js
```

Then load this folder as an unpacked extension (`chrome://extensions` → **Developer mode** →
**Load unpacked**). Usage: [Record a test](https://doc-detective.com/docs/get-started/record-a-test).

| File | Role |
|---|---|
| `manifest.json` | Manifest V3. |
| `content.js` | Starts the shared recorder in the tab being recorded and forwards its events. |
| `background.js` | Keeps the recording (tab and events) in session storage across page loads. |
| `popup.html`, `popup.js` | Start, stop, edit, download, and copy the recorded spec. |
