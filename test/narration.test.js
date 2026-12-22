// Captions and voiceover on `record` (ADR 01311): the pure parts — choosing
// each step's line, resolving settings, cue timing, sidecar formats, the PCM
// track, and the narration hash. The run-time hooks are covered by fixtures in
// test/core-artifacts/recording/narration*.spec.json.
import { expect } from "chai";
import fs from "node:fs";
import { runStepLoop } from "../dist/core/portable/loop.js";
import os from "node:os";
import path from "node:path";
import {
  proseLine,
  lineForStep,
  resolveNarration,
  renderVtt,
  renderSrt,
  closeCaptionCues,
  narrationWav,
  narrationHash,
  sidecarPaths,
  storedNarrationHash,
  speechUnavailable,
  kokoroVoice,
  startNarration,
  narrationChanged,
  markNarrationsDirty,
  restartNarration,
  finalizeNarration,
} from "../dist/core/narration.js";

describe("narration: lines from prose", function () {
  const doc = [
    "# Create a project",
    "",
    "1. Go to [the dashboard](http://localhost:8092/index.html).",
    "2. Click **New project**.",
    '3. Type "Spring launch" in the name field, then click **Save**. The project opens.',
    "",
    "Run `npm test` to check it. <!-- step {\"runShell\":\"npm test\"} -->",
  ].join("\n");
  const at = (needle, nth = 0) => {
    let i = -1;
    for (let k = 0; k <= nth; k++) i = doc.indexOf(needle, i + 1);
    return { line: 1, startIndex: i, endIndex: i + needle.length };
  };

  it("takes the sentence around the step, without the list marker or link target", function () {
    expect(proseLine(doc, at("[the dashboard]"))).to.equal("Go to the dashboard.");
  });

  it("strips emphasis", function () {
    expect(proseLine(doc, at("**New project**"))).to.equal("Click New project.");
  });

  it("keeps a sentence with two steps whole, and stops at the sentence's end", function () {
    expect(proseLine(doc, at("**Save**"))).to.equal('Type "Spring launch" in the name field, then click Save.');
  });

  it("drops inline code backticks and HTML comments", function () {
    expect(proseLine(doc, at("npm test"))).to.equal("Run npm test to check it.");
  });

  it("gives an inline step comment the sentence before it on the same line", function () {
    const page = 'Intro. Click **Save** to keep it. <!-- step {"click":"Save"} -->';
    const i = page.indexOf("<!--");
    expect(proseLine(page, { line: 1, startIndex: i, endIndex: page.length })).to.equal("Click Save to keep it.");
  });

  it("gives a step comment on its own line the last sentence of the block above", function () {
    const page = 'Open the page. Then click **Save**.\n<!-- step {"click":"Save"} -->\n';
    const i = page.indexOf("<!--");
    expect(proseLine(page, { line: 2, startIndex: i, endIndex: page.length - 1 })).to.equal("Then click Save.");
  });

  it("keeps underscores inside a word", function () {
    const page = "Set _max_retries_ in `retry_limit` to 3.";
    expect(proseLine(page, { line: 1, startIndex: 4, endIndex: 5 })).to.equal("Set max_retries in retry_limit to 3.");
  });

  it("ignores a sentence break inside a step comment", function () {
    const page = 'Open the page. <!-- step {"type":"Hi. There"} -->';
    const i = page.indexOf("<!--");
    expect(proseLine(page, { line: 1, startIndex: i, endIndex: page.length })).to.equal("Open the page.");
  });

  it("returns null without a usable location", function () {
    expect(proseLine(doc, undefined)).to.equal(null);
    expect(proseLine(doc, { line: 1 })).to.equal(null);
  });
});

describe("narration: the line for a step", function () {
  const read = (file) => (file === "page.md" ? "Click **Save** to keep it." : "Other file. Click **Go**.");
  const loc = (file) => ({ line: 1, startIndex: 6, endIndex: 14, ...(file ? { file } : {}) });

  it("uses the step's caption first", function () {
    expect(lineForStep({ click: "Save", caption: "Save it.", location: loc() }, "page.md", read)).to.equal("Save it.");
  });

  it("uses the prose sentence for a detected step", function () {
    expect(lineForStep({ click: "Save", location: loc() }, "page.md", read)).to.equal("Click Save to keep it.");
  });

  it("reads location.file over the spec's content path", function () {
    expect(lineForStep({ click: "Go", location: { line: 1, startIndex: 18, endIndex: 24, file: "inc.md" } }, "page.md", read)).to.equal(
      "Click Go.",
    );
  });

  it("gives record, stopRecord, wait and annotate no line from detection", function () {
    for (const step of [{ record: true }, { stopRecord: true }, { wait: 500 }, { annotate: {} }]) {
      expect(lineForStep({ ...step, location: loc() }, "page.md", read), JSON.stringify(step)).to.equal(null);
    }
  });

  it("still lets those steps speak an explicit caption", function () {
    expect(lineForStep({ wait: 500, caption: "Wait for it." }, "page.md", read)).to.equal("Wait for it.");
  });

  it("reads no prose from a spec file: JSON and YAML steps carry a location too", function () {
    for (const file of ["spec.json", "spec.yaml", "spec.yml", "SPEC.JSON"]) {
      expect(lineForStep({ click: "Save", location: loc() }, file, () => "Click **Save** to keep it."), file).to.equal(null);
    }
  });

  it("gives a step with neither caption nor location no line", function () {
    expect(lineForStep({ click: "Save" }, "page.md", read)).to.equal(null);
  });
});

describe("narration: resolving settings", function () {
  let dir;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-narration-"));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const base = (record, extra = {}) => ({
    record,
    targetPath: path.join(dir, "out.mp4"),
    configDir: dir,
    specDir: dir,
    ...extra,
  });

  it("is off for the string and boolean forms, and without captions or voice", function () {
    expect(resolveNarration(base("out.mp4"))).to.equal(null);
    expect(resolveNarration(base(true))).to.equal(null);
    expect(resolveNarration(base({ path: "out.mp4" }))).to.equal(null);
    expect(resolveNarration(base({ path: "out.mp4", captions: false, voiceover: false }))).to.equal(null);
  });

  it("defaults captions to an embedded VTT track", function () {
    const n = resolveNarration(base({ captions: true }));
    expect(n.captions).to.deep.equal({ format: "vtt", embed: true, burn: false });
    expect(n.voiceover).to.equal(null);
  });

  it("merges a captions object over the defaults", function () {
    expect(resolveNarration(base({ captions: { format: "srt", burn: true } })).captions).to.deep.equal({
      format: "srt",
      embed: true,
      burn: true,
    });
  });

  it("turns captions on when voiceover is set", function () {
    const n = resolveNarration(base({ voiceover: true }));
    expect(n.captions.format).to.equal("vtt");
    expect(n.voiceover).to.deep.equal({ voice: "heart", speed: 1, quality: "full", pronunciations: {} });
  });

  it("takes the config's voiceover for voiceover: true, and overrides it field by field", function () {
    const configVoiceover = { voice: "michael", speed: 1.2 };
    expect(resolveNarration(base({ voiceover: true }, { configVoiceover })).voiceover).to.include({ voice: "michael", speed: 1.2 });
    expect(resolveNarration(base({ voiceover: { speed: 0.9 } }, { configVoiceover })).voiceover).to.include({
      voice: "michael",
      speed: 0.9,
    });
  });

  it("reads a voice name as the string form, on record and in config", function () {
    expect(resolveNarration(base({ voiceover: "michael" })).voiceover).to.include({ voice: "michael", speed: 1 });
    expect(resolveNarration(base({ voiceover: true }, { configVoiceover: "michael" })).voiceover).to.include({ voice: "michael" });
    expect(
      resolveNarration(base({ voiceover: "heart" }, { configVoiceover: { voice: "michael", speed: 1.2 } })).voiceover,
    ).to.include({ voice: "heart", speed: 1.2 });
  });

  it("merges pronunciations: config, then record, later winning", function () {
    const configVoiceover = { pronunciations: { kubectl: "cube control", SQL: "sequel" } };
    const n = resolveNarration(base({ voiceover: { pronunciations: { SQL: "S Q L" } } }, { configVoiceover }));
    expect(n.voiceover.pronunciations).to.deep.equal({ kubectl: "cube control", SQL: "S Q L" });
  });

  it("reads a pronunciation file relative to the config, and one on record relative to the spec", function () {
    fs.mkdirSync(path.join(dir, "cfg"));
    fs.mkdirSync(path.join(dir, "spec"));
    fs.writeFileSync(path.join(dir, "cfg", "p.json"), JSON.stringify({ kubectl: "cube control" }));
    fs.writeFileSync(path.join(dir, "spec", "p.json"), JSON.stringify({ nginx: "engine X" }));
    const n = resolveNarration(
      base(
        { voiceover: { pronunciations: "p.json" } },
        { configVoiceover: { pronunciations: "p.json" }, configDir: path.join(dir, "cfg"), specDir: path.join(dir, "spec") },
      ),
    );
    expect(n.voiceover.pronunciations).to.deep.equal({ kubectl: "cube control", nginx: "engine X" });
  });

  it("throws for a pronunciation file that's missing or isn't JSON, naming the file and line", function () {
    expect(() => resolveNarration(base({ voiceover: { pronunciations: "nope.json" } }))).to.throw(/nope\.json/);
    fs.writeFileSync(path.join(dir, "bad.json"), '{\n  "kubectl": "cube control",\n  oops\n}');
    expect(() => resolveNarration(base({ voiceover: { pronunciations: "bad.json" } }))).to.throw(/bad\.json.*line 3/);
  });

  it("throws for a pronunciation file whose entries aren't valid", function () {
    fs.writeFileSync(path.join(dir, "p.json"), JSON.stringify({ k: { say: "a", phonemes: "b" } }));
    expect(() => resolveNarration(base({ voiceover: { pronunciations: "p.json" } }))).to.throw(/p\.json/);
  });

  it("warns and keeps captions only for a voice on a .gif", function () {
    const n = resolveNarration(base({ voiceover: true }, { targetPath: path.join(dir, "out.gif") }));
    expect(n.voiceover).to.equal(null);
    expect(n.captions.embed).to.equal(false);
    expect(n.warnings.join(" ")).to.match(/GIF/i);
  });

  it("warns and keeps captions only for a voice in a non-English locale, but allows en-GB", function () {
    const de = resolveNarration(base({ voiceover: true }, { locale: "de-DE" }));
    expect(de.voiceover).to.equal(null);
    expect(de.warnings.join(" ")).to.match(/de-DE/);
    expect(resolveNarration(base({ voiceover: true }, { locale: "en-GB" })).voiceover).to.not.equal(null);
  });
});

describe("narration: cues and sidecars", function () {
  const cues = [
    { startMs: 0, endMs: 2500, text: "Go to the dashboard." },
    { startMs: 3723, endMs: 65_004, text: "Click New project." },
  ];

  it("renders WebVTT", function () {
    expect(renderVtt(cues)).to.equal(
      "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.500\nGo to the dashboard.\n\n2\n00:00:03.723 --> 00:01:05.004\nClick New project.\n",
    );
  });

  it("renders SubRip", function () {
    expect(renderSrt(cues)).to.equal(
      "1\n00:00:00,000 --> 00:00:02,500\nGo to the dashboard.\n\n2\n00:00:03,723 --> 00:01:05,004\nClick New project.\n",
    );
  });

  it("closes caption-only cues at the next cue's start, and the last at the recording's end", function () {
    const open = [
      { startMs: 100, text: "a" },
      { startMs: 1500, text: "b" },
    ];
    expect(closeCaptionCues(open, 4000)).to.deep.equal([
      { startMs: 100, endMs: 1500, text: "a" },
      { startMs: 1500, endMs: 4000, text: "b" },
    ]);
  });

  it("names sidecars after the video", function () {
    expect(sidecarPaths(path.join("v", "demo.mp4"), "srt")).to.deep.equal({
      captions: path.join("v", "demo.srt"),
      cues: path.join("v", "demo.cues.json"),
    });
  });
});

describe("narration: the audio track", function () {
  it("lays each clip at its cue offset in one 16-bit mono WAV", function () {
    const rate = 1000;
    const wav = narrationWav(
      [
        { startMs: 0, samples: new Float32Array([0.5]), sampleRate: rate },
        { startMs: 10, samples: new Float32Array([-1, 1]), sampleRate: rate },
      ],
      rate,
    );
    expect(wav.toString("ascii", 0, 4)).to.equal("RIFF");
    expect(wav.readUInt16LE(22)).to.equal(1);
    expect(wav.readUInt32LE(24)).to.equal(rate);
    const sample = (i) => wav.readInt16LE(44 + i * 2);
    expect(sample(0)).to.equal(16384);
    expect(sample(5)).to.equal(0);
    expect(sample(10)).to.equal(-32768);
    expect(sample(11)).to.equal(32767);
  });
});

describe("narration: the hash", function () {
  const settings = {
    captions: { format: "vtt", embed: true, burn: false },
    voiceover: { voice: "heart", speed: 1, quality: "full", pronunciations: { b: "x", a: "y" } },
  };

  it("depends on the lines and settings, not on timing or key order", function () {
    const h = narrationHash(["Go.", "Click."], settings);
    const reordered = { ...settings, voiceover: { ...settings.voiceover, pronunciations: { a: "y", b: "x" } } };
    expect(narrationHash(["Go.", "Click."], reordered)).to.equal(h);
    expect(narrationHash(["Go.", "Click it."], settings)).to.not.equal(h);
    expect(narrationHash(["Go.", "Click."], { ...settings, voiceover: { ...settings.voiceover, speed: 1.1 } })).to.not.equal(h);
    expect(narrationHash(["Go.", "Click."], { ...settings, voiceover: null })).to.not.equal(h);
  });

  it("reads the stored hash beside a video, or undefined when there's none", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-narration-"));
    try {
      const video = path.join(dir, "demo.mp4");
      expect(storedNarrationHash(video)).to.equal(undefined);
      fs.writeFileSync(path.join(dir, "demo.cues.json"), JSON.stringify({ narrationHash: "abc" }));
      expect(storedNarrationHash(video)).to.equal("abc");
      fs.writeFileSync(path.join(dir, "demo.cues.json"), "not json");
      expect(storedNarrationHash(video)).to.equal(undefined);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("narration: the loaded speech library", function () {
  it("accepts a library with synthesize and validatePronunciations", function () {
    expect(speechUnavailable({ synthesize() {}, validatePronunciations() {} })).to.equal(undefined);
  });

  it("names an older library without speech, so the voice is skipped rather than failing the step", function () {
    for (const mod of [{}, { synthesize() {} }, { validatePronunciations() {} }, null]) {
      expect(speechUnavailable(mod), JSON.stringify(mod)).to.match(/0\.7\.0/);
    }
  });
});

describe("narration: voice names", function () {
  it("maps each name to its Kokoro voice", function () {
    expect(kokoroVoice("heart")).to.equal("af_heart");
    expect(kokoroVoice("michael")).to.equal("am_michael");
  });
});

describe("narration: spans that can't be judged", function () {
  const settings = (extra = {}) => ({ captions: { format: "vtt", embed: true, burn: false }, voiceover: null, warnings: [], ...extra });
  let dir;
  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-narration-"));
  });
  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("can't judge a span whose voice was skipped", function () {
    const video = path.join(dir, "a.mp4");
    fs.writeFileSync(sidecarPaths(video, "vtt").cues, JSON.stringify({ narrationHash: "x" }));
    const state = startNarration(settings({ voiceSkipped: true }), false);
    expect(narrationChanged({ narration: state }, video)).to.equal(undefined);
  });

  it("can't judge a span where a step failed, from the step loop's own report", async function () {
    const video = path.join(dir, "a.mp4");
    fs.writeFileSync(sidecarPaths(video, "vtt").cues, JSON.stringify({ narrationHash: "x" }));
    const recording = { narration: startNarration(settings(), false) };
    const hosts = [{ state: { recordings: [recording] } }];
    const loop = (status) =>
      runStepLoop([{ wait: 1 }], {
        allowUnsafe: true,
        unsafeDescription: "",
        push: () => {},
        failRouted: () => {},
        runStep: async () => ({ status, description: "" }),
        afterRun: async (_step, _i, report) => markNarrationsDirty(hosts, report),
      });
    await loop("PASS");
    expect(narrationChanged(recording, video)).to.equal(true);
    await loop("FAIL");
    expect(narrationChanged(recording, video)).to.equal(undefined);
  });

  it("restarts the clock and drops cues when a late capture starts", function () {
    const state = startNarration(settings(), false);
    state.startedAt -= 10_000;
    state.lines.push("One.");
    state.cues.push({ startMs: 9_000, text: "One." });
    state.holdUntil = Date.now() + 5_000;
    restartNarration(state);
    expect(Date.now() - state.startedAt).to.be.below(100);
    expect(state.cues).to.deep.equal([]);
    expect(state.lines).to.deep.equal(["One."]);
    expect(state.holdUntil).to.equal(0);
  });
});

describe("narration: a failed mux", function () {
  this.timeout(60000);
  it("leaves no cues.json, so a later run can't read the un-muxed video as current", async function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-mux-fail-"));
    try {
      const video = path.join(dir, "broken.mp4");
      fs.writeFileSync(video, "not a video");
      const state = startNarration({ captions: { format: "vtt", embed: true, burn: false }, voiceover: null, warnings: [] }, false);
      state.lines.push("Click Save.");
      state.cues.push({ startMs: 0, text: "Click Save." });
      let threw = false;
      try {
        await finalizeNarration({ config: {}, recording: { narration: state }, videoPath: video });
      } catch {
        threw = true;
      }
      expect(threw).to.equal(true);
      expect(fs.existsSync(sidecarPaths(video, "vtt").cues)).to.equal(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
