// Tests for the post-run hints system.
//
// Imports from the compiled output (`dist/hints/...`), matching the
// pattern used by `test/utils.test.js`. Re-run `npm run compile` after
// editing any `src/hints/*.ts` file before running these tests.

import { renderMarkdown, supportsOsc8 } from "../dist/hints/render.js";
import {
  buildHintContext,
  parseOriginUrl,
  readGitOriginUrl,
  detectDocDetectiveWorkflow,
  walkResults,
  readNpmScripts,
  detectOutputDirGitignored,
  gitignoreCovers,
  parseNodeMajor,
  detectManagedWdaProducts,
  runInvokesDocDetective,
  VIEWPORT_FLOOR_TOLERANCE_PX,
  SURFACE_SENSITIVE_HINT_KEYS,
  ANNOTATION_TARGET_MISSING,
} from "../dist/hints/context.js";
import { SURFACE_SENSITIVE_STEP_KEYS } from "../dist/runtime/browserStepKeys.js";
import { resolveAnnotationRects } from "../dist/core/annotations/geometry.js";
import { maybeShowHint, pickByPriority, priorityWeight } from "../dist/hints/index.js";
import { HINTS } from "../dist/hints/hints.js";
import { maskString, registerEnvValues, resetMasking } from "../dist/core/masking.js";
import { resolveLanguage } from "../dist/core/tests/runCodeLanguages.js";
import { httpRequest } from "../dist/core/tests/httpRequest.js";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const CLI = path.join(REPO_ROOT, "bin", "doc-detective.js");

before(async function () {
  const { expect } = await import("chai");
  global.expect = expect;
});

// Create an isolated tmpdir for fixture filesystems used by context tests.
// Each describe block that needs one creates its own to avoid cross-talk.
function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dd-hints-"));
}

function rmTmpDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // best-effort
  }
}

describe("hints/render", function () {
  // These assert escape codes, which only print where color is on.
  let savedForceColor;
  before(function () {
    savedForceColor = process.env.FORCE_COLOR;
    process.env.FORCE_COLOR = "1";
  });
  after(function () {
    if (savedForceColor === undefined) delete process.env.FORCE_COLOR;
    else process.env.FORCE_COLOR = savedForceColor;
  });

  describe("renderMarkdown", function () {
    it("renders **bold** with the SGR bold code and a reset", function () {
      const out = renderMarkdown("hello **world** end", { osc8: false });
      expect(out).to.include("\x1b[1mworld\x1b[0m");
      expect(out).to.include("hello ");
      expect(out).to.include(" end");
    });

    it("renders _italic_ with the SGR italic code", function () {
      const out = renderMarkdown("an _italic_ word", { osc8: false });
      expect(out).to.include("\x1b[3mitalic\x1b[0m");
    });

    it("does not treat snake_case as italic", function () {
      const out = renderMarkdown("call my_helper_function here", { osc8: false });
      expect(out).to.equal("call my_helper_function here");
    });

    it("renders `inline code` in cyan", function () {
      const out = renderMarkdown("run `npm test` now", { osc8: false });
      expect(out).to.include("\x1b[36mnpm test\x1b[0m");
    });

    it("does not interpret markdown inside inline code", function () {
      // The asterisks inside backticks must not become bold.
      const out = renderMarkdown("use `**not bold**` here", { osc8: false });
      expect(out).to.include("\x1b[36m**not bold**\x1b[0m");
      expect(out).to.not.include("\x1b[1m");
    });

    it("renders fenced code blocks with each line indented and cyan", function () {
      const md = "before\n```\nline-one\nline-two\n```\nafter";
      const out = renderMarkdown(md, { osc8: false });
      const lines = out.split("\n");
      expect(lines[0]).to.equal("before");
      expect(lines[1]).to.equal(`  \x1b[36mline-one\x1b[0m`);
      expect(lines[2]).to.equal(`  \x1b[36mline-two\x1b[0m`);
      expect(lines[3]).to.equal("after");
    });

    it("renders [text](url) as text (cyan url) when osc8 is false", function () {
      const out = renderMarkdown("see [the docs](https://x.example) ok", {
        osc8: false,
      });
      expect(out).to.include("the docs (\x1b[36mhttps://x.example\x1b[0m)");
    });

    it("renders [text](url) as an OSC 8 hyperlink when osc8 is true", function () {
      const out = renderMarkdown("see [the docs](https://x.example) ok", {
        osc8: true,
      });
      expect(out).to.include(
        "\x1b]8;;https://x.example\x07the docs\x1b]8;;\x07"
      );
    });

    it("renders '- ' and '* ' list items as bulleted lines", function () {
      const md = "- first\n* second";
      const out = renderMarkdown(md, { osc8: false });
      const lines = out.split("\n");
      expect(lines[0]).to.equal("  • first");
      expect(lines[1]).to.equal("  • second");
    });

    it("applies inline formatting inside list items", function () {
      const out = renderMarkdown("- run `npm test`", { osc8: false });
      expect(out).to.include("• run \x1b[36mnpm test\x1b[0m");
    });
  });

  describe("supportsOsc8", function () {
    it("returns false when NO_COLOR is set", function () {
      expect(supportsOsc8({ NO_COLOR: "1", TERM_PROGRAM: "iTerm.app" })).to.be
        .false;
    });

    it("returns false when TERM is dumb", function () {
      expect(supportsOsc8({ TERM: "dumb", TERM_PROGRAM: "iTerm.app" })).to.be
        .false;
    });

    it("returns true for known-good terminals", function () {
      expect(supportsOsc8({ TERM_PROGRAM: "iTerm.app" })).to.be.true;
      expect(supportsOsc8({ TERM_PROGRAM: "vscode" })).to.be.true;
      expect(supportsOsc8({ WT_SESSION: "abc" })).to.be.true;
    });

    it("returns false for unknown terminals", function () {
      expect(supportsOsc8({})).to.be.false;
    });
  });
});

describe("hints/context", function () {
  // Several of these tests build isolated tmpdir filesystems and walk them; on
  // the slowest CI cell (windows-latest, node 24) under a fully loaded test
  // process that fs work can exceed mocha's 2s default. Give the group headroom
  // — still bounded, so a real hang still fails — rather than flake.
  this.timeout(15000);

  describe("parseOriginUrl", function () {
    it("returns the origin url from a typical .git/config", function () {
      const cfg = [
        "[core]",
        "\trepositoryformatversion = 0",
        "[remote \"origin\"]",
        "\turl = https://github.com/foo/bar.git",
        "\tfetch = +refs/heads/*:refs/remotes/origin/*",
      ].join("\n");
      expect(parseOriginUrl(cfg)).to.equal("https://github.com/foo/bar.git");
    });

    it("ignores comments before reaching origin", function () {
      const cfg = [
        "# a comment",
        "[remote \"origin\"]",
        "\turl = git@github.com:foo/bar.git ; trailing semicolon comment",
      ].join("\n");
      expect(parseOriginUrl(cfg)).to.equal("git@github.com:foo/bar.git");
    });

    it("returns null when no origin section exists", function () {
      const cfg = [
        "[remote \"upstream\"]",
        "\turl = https://example.com/x/y.git",
      ].join("\n");
      expect(parseOriginUrl(cfg)).to.equal(null);
    });

    it("returns null on empty input", function () {
      expect(parseOriginUrl("")).to.equal(null);
    });
  });

  describe("readGitOriginUrl", function () {
    it("walks up to find .git/config", function () {
      const root = makeTmpDir();
      try {
        const nested = path.join(root, "a", "b", "c");
        fs.mkdirSync(nested, { recursive: true });
        fs.mkdirSync(path.join(root, ".git"), { recursive: true });
        fs.writeFileSync(
          path.join(root, ".git", "config"),
          "[remote \"origin\"]\n\turl = https://github.com/foo/bar.git\n"
        );
        expect(readGitOriginUrl(nested)).to.equal(
          "https://github.com/foo/bar.git"
        );
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns null when no .git is found", function () {
      const root = makeTmpDir();
      try {
        // No .git anywhere in the tree.
        expect(readGitOriginUrl(root)).to.equal(null);
      } finally {
        rmTmpDir(root);
      }
    });
  });

  describe("detectDocDetectiveWorkflow", function () {
    it("returns false when .github/workflows does not exist", function () {
      const root = makeTmpDir();
      try {
        expect(detectDocDetectiveWorkflow(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns true when a workflow uses a doc-detective/* action", function () {
      const root = makeTmpDir();
      try {
        const dir = path.join(root, ".github", "workflows");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "docs.yml"),
          [
            "name: docs",
            "on: [push]",
            "jobs:",
            "  test:",
            "    runs-on: ubuntu-latest",
            "    steps:",
            "      - uses: actions/checkout@v4",
            "      - uses: doc-detective/run-action@v1",
          ].join("\n")
        );
        expect(detectDocDetectiveWorkflow(root)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns true when a step runs a doc-detective command", function () {
      const root = makeTmpDir();
      try {
        const dir = path.join(root, ".github", "workflows");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "docs.yaml"),
          [
            "jobs:",
            "  t:",
            "    runs-on: ubuntu-latest",
            "    steps:",
            "      - run: npx doc-detective runTests",
          ].join("\n")
        );
        expect(detectDocDetectiveWorkflow(root)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns false when doc-detective only appears in YAML comments", function () {
      const root = makeTmpDir();
      try {
        const dir = path.join(root, ".github", "workflows");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "docs.yml"),
          [
            "# We could use doc-detective here someday",
            "jobs:",
            "  t:",
            "    runs-on: ubuntu-latest",
            "    steps:",
            "      # - uses: doc-detective/run-action@v1",
            "      - uses: actions/checkout@v4",
          ].join("\n")
        );
        expect(detectDocDetectiveWorkflow(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("does not false-positive on similarly named tools", function () {
      const root = makeTmpDir();
      try {
        const dir = path.join(root, ".github", "workflows");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "x.yml"),
          [
            "jobs:",
            "  t:",
            "    steps:",
            "      - run: my-doc-detective-fork --help",
          ].join("\n")
        );
        expect(detectDocDetectiveWorkflow(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns false on malformed YAML without throwing", function () {
      const root = makeTmpDir();
      try {
        const dir = path.join(root, ".github", "workflows");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, "broken.yml"), ":\n  - oops [\n");
        expect(detectDocDetectiveWorkflow(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("does NOT match `run: echo doc-detective` or similar non-command mentions", function () {
      // Regression for over-eager run-string matching that would
      // suppress installGithubAction onboarding hints when a workflow
      // merely *mentions* doc-detective (e.g. in echo, grep, comments).
      const root = makeTmpDir();
      try {
        const dir = path.join(root, ".github", "workflows");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          path.join(dir, "noise.yml"),
          [
            "jobs:",
            "  t:",
            "    runs-on: ubuntu-latest",
            "    steps:",
            "      - run: echo doc-detective is a tool",
            "      - run: grep doc-detective package.json",
          ].join("\n")
        );
        expect(detectDocDetectiveWorkflow(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("walks up to find .github/workflows defined at the repo root", function () {
      // doc-detective run from a subdirectory should still detect a
      // workflow that lives at the repo root.
      const root = makeTmpDir();
      try {
        const wfDir = path.join(root, ".github", "workflows");
        fs.mkdirSync(wfDir, { recursive: true });
        fs.writeFileSync(
          path.join(wfDir, "docs.yml"),
          ["jobs:", "  t:", "    steps:", "      - run: npx doc-detective"].join("\n")
        );
        const subdir = path.join(root, "packages", "docs-site");
        fs.mkdirSync(subdir, { recursive: true });
        expect(detectDocDetectiveWorkflow(subdir)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });
  });

  describe("runInvokesDocDetective", function () {
    // Positive cases: doc-detective is an actual command invocation.
    const matches = [
      "doc-detective",
      "doc-detective --logLevel info",
      "npx doc-detective",
      "npx -y doc-detective",
      "npx --silent doc-detective --version",
      "yarn doc-detective",
      "pnpm doc-detective",
      "pnpm dlx doc-detective",
      "bunx doc-detective",
      "cd docs && doc-detective",
      "cd docs && npx doc-detective",
      "echo starting; doc-detective",
      "doc-detective || echo failed",
      "cmd1 \n cmd2 \n doc-detective",
    ];
    for (const cmd of matches) {
      it(`matches: ${cmd}`, function () {
        expect(runInvokesDocDetective(cmd)).to.equal(true);
      });
    }

    // Negative cases: doc-detective is mentioned but not invoked.
    const nonMatches = [
      "echo doc-detective",
      "echo \"using doc-detective\"",
      "grep doc-detective package.json",
      "echo 'doc-detective is a tool'",
      "doc-detective-helper --run", // word boundary
      "my-doc-detective-fork",
      "",
      "cd packages",
    ];
    for (const cmd of nonMatches) {
      it(`does NOT match: ${cmd || "(empty)"}`, function () {
        expect(runInvokesDocDetective(cmd)).to.equal(false);
      });
    }

    it("returns false on non-string input", function () {
      expect(runInvokesDocDetective(undefined)).to.equal(false);
      expect(runInvokesDocDetective(null)).to.equal(false);
      expect(runInvokesDocDetective(42)).to.equal(false);
    });
  });

  describe("walkResults", function () {
    it("detects iOS device contexts (powers prebuildWebDriverAgent)", function () {
      const ios = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  { device: { platform: "ios", name: "iPhone 16" }, steps: [] },
                ],
              },
            ],
          },
        ],
      });
      expect(ios.ranIosContexts).to.equal(true);

      const android = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  { device: { platform: "android", name: "Pixel" }, steps: [] },
                ],
              },
            ],
          },
        ],
      });
      expect(android.ranIosContexts).to.equal(false);

      expect(walkResults({ specs: [] }).ranIosContexts).to.equal(false);
    });

    it("detects native mobile contexts from the context platform when the authored device has none", function () {
      // The runner reports the authored device as written: a name string, or
      // a descriptor whose platform the context implies.
      const walk = (context) =>
        walkResults({ specs: [{ tests: [{ contexts: [{ steps: [], ...context }] }] }] });
      const iosString = walk({ platform: "ios", device: "iPhone 16" });
      expect(iosString.ranIosContexts).to.equal(true);
      expect(iosString.ranMobileContexts).to.equal(true);
      const iosDescriptor = walk({ platform: "ios", device: { name: "iPhone 16" } });
      expect(iosDescriptor.ranIosContexts).to.equal(true);
      expect(iosDescriptor.ranMobileContexts).to.equal(true);
      const android = walk({ platform: "android", device: "pixel7" });
      expect(android.ranIosContexts).to.equal(false);
      expect(android.ranMobileContexts).to.equal(true);
      const desktop = walk({ platform: "windows", browser: { name: "chrome" } });
      expect(desktop.ranMobileContexts).to.equal(false);
      // A skipped mobile context never reached a device, so it carries
      // `platform` but no `device` and mustn't count as having run.
      const skippedIos = walk({ platform: "ios", result: "SKIPPED" });
      expect(skippedIos.ranIosContexts).to.equal(false);
      expect(skippedIos.ranMobileContexts).to.equal(false);
    });

    it("sets hasStaleRecordings when a step report carries outputs.stale (phantom span)", function () {
      const stale = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  {
                    steps: [
                      { stopRecord: true, outputs: { stale: true } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect(stale.hasStaleRecordings).to.equal(true);
      const fresh = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  { steps: [{ stopRecord: true, outputs: { stale: false } }] },
                ],
              },
            ],
          },
        ],
      });
      expect(fresh.hasStaleRecordings).to.equal(false);
    });

    it("collects step types, browsers, screenshot/recording flags from a typical results shape", function () {
      const data = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  {
                    browser: { name: "chrome" },
                    steps: [
                      { goTo: "https://example.com" },
                      { click: { selector: "#go" } },
                      { screenshot: true },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect([...data.usedStepTypes].sort()).to.deep.equal([
        "click",
        "goTo",
        "screenshot",
      ]);
      expect([...data.usedBrowserContexts]).to.deep.equal(["chrome"]);
      expect(data.producedScreenshots).to.equal(true);
      expect(data.producedRecordings).to.equal(false);
    });

    // Regression: v3 `screenshot` and `record` step fields accept
    // `true`, a string path, OR an object. The earlier helper
    // (`truthyOrObject`) only counted boolean+object, silently
    // missing the string form — so suites that wrote
    // `screenshot: "home.png"` would still trigger `useScreenshotStep`
    // even though they're already using screenshots. Each form gets a
    // positive test below; the `false` opt-out gets a negative test.
    for (const screenshotValue of [true, "home.png", { path: "x.png" }]) {
      it(`producedScreenshots is true for ${JSON.stringify(screenshotValue)}`, function () {
        const data = walkResults({
          specs: [{ tests: [{ contexts: [{ steps: [{ screenshot: screenshotValue }] }] }] }],
        });
        expect(data.producedScreenshots).to.equal(true);
      });
    }
    it("usedAnnotations is true when a screenshot step declares annotations", function () {
      const data = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  {
                    steps: [
                      {
                        screenshot: {
                          path: "x.png",
                          annotations: [{ outline: "#a" }],
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect(data.usedAnnotations).to.equal(true);
    });

    // `screenshot` is boolean | string | object, so the annotations read has to
    // survive the non-object forms and an empty array.
    for (const screenshotValue of [
      true,
      "home.png",
      { path: "x.png" },
      { path: "x.png", annotations: [] },
    ]) {
      it(`usedAnnotations is false for ${JSON.stringify(screenshotValue)}`, function () {
        const data = walkResults({
          specs: [
            { tests: [{ contexts: [{ steps: [{ screenshot: screenshotValue }] }] }] },
          ],
        });
        expect(data.usedAnnotations).to.equal(false);
      });
    }

    for (const recordValue of [true, "run.webm", { path: "x.mp4", directory: "out" }]) {
      it(`producedRecordings is true for ${JSON.stringify(recordValue)}`, function () {
        const data = walkResults({
          specs: [{ tests: [{ contexts: [{ steps: [{ record: recordValue }] }] }] }],
        });
        expect(data.producedRecordings).to.equal(true);
      });
    }
    it("producedRecordings is true for a context's saved automatic recording", function () {
      const data = walkResults({
        specs: [{ tests: [{ contexts: [{ autoRecording: { result: "PASS", recordingPath: "c.mp4" }, steps: [] }] }] }],
      });
      expect(data.producedRecordings).to.equal(true);
    });
    it("producedRecordings is false for an automatic recording that saved no file", function () {
      const data = walkResults({
        specs: [{ tests: [{ contexts: [{ autoRecording: { result: "SKIPPED" }, steps: [] }] }] }],
      });
      expect(data.producedRecordings).to.equal(false);
    });
    it("producedScreenshots is false when screenshot is explicitly disabled", function () {
      // `false` is the explicit opt-out form; treat it as non-producing.
      const data = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [{ screenshot: false }] }] }] }],
      });
      expect(data.producedScreenshots).to.equal(false);
    });

    it("producedAutoScreenshots is true when a step carries an autoScreenshotPath", function () {
      // Auto screenshots land in the separate `autoScreenshotPath` result field
      // (a relative path string), not `screenshot`.
      const data = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  { steps: [{ goTo: "x", autoScreenshotPath: "screenshots/a/01-goTo.png" }] },
                ],
              },
            ],
          },
        ],
      });
      expect(data.producedAutoScreenshots).to.equal(true);
      // The plain screenshot flag stays false — different field.
      expect(data.producedScreenshots).to.equal(false);
    });

    it("producedAutoScreenshots is false for an empty autoScreenshotPath or the old field name", function () {
      for (const step of [{ autoScreenshotPath: "" }, { autoScreenshot: "screenshots/a/01-goTo.png" }]) {
        const data = walkResults({
          specs: [{ tests: [{ contexts: [{ steps: [{ goTo: "x", ...step }] }] }] }],
        });
        expect(data.producedAutoScreenshots).to.equal(false);
      }
    });

    it("flags usedSelectorOnlyFinds when find uses selector with no stable sibling", function () {
      const data = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [{ find: { selector: "#x" } }] }] }] }],
      });
      expect(data.usedSelectorOnlyFinds).to.equal(true);
    });

    it("does NOT flag usedSelectorOnlyFinds when elementImage narrows the selector", function () {
      for (const elementImage of ["save.svg", { path: "save.svg", threshold: 0.95 }]) {
        const data = walkResults({
          specs: [{ tests: [{ contexts: [{ steps: [{ find: { selector: "#x", elementImage } }] }] }] }],
        });
        expect(data.usedSelectorOnlyFinds).to.equal(false);
      }
    });

    it("does NOT flag usedSelectorOnlyFinds when a stable sibling is present", function () {
      const data = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  {
                    steps: [
                      { find: { selector: "#x", elementText: "Sign in" } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect(data.usedSelectorOnlyFinds).to.equal(false);
    });

    it("flags hasRelativeUrls for goTo with a path-only URL", function () {
      const data = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [{ goTo: "/login" }] }] }] }],
      });
      expect(data.hasRelativeUrls).to.equal(true);
    });

    it("does NOT flag hasRelativeUrls for about: and data: URLs (ADR 01314)", function () {
      const data = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [{ goTo: "about:blank" }, { goTo: "data:," }] }] }] }],
      });
      expect(data.hasRelativeUrls).to.equal(false);
    });

    it("does NOT flag hasRelativeUrls for fully-qualified https URLs", function () {
      const data = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  { steps: [{ goTo: "https://example.com/login" }] },
                ],
              },
            ],
          },
        ],
      });
      expect(data.hasRelativeUrls).to.equal(false);
    });

    it("flags hasCurlInRunShell when a runShell command contains curl", function () {
      const data = walkResults({
        specs: [
          {
            tests: [
              {
                contexts: [
                  {
                    steps: [
                      { runShell: { command: "curl -sS https://x" } },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
      expect(data.hasCurlInRunShell).to.equal(true);
    });

    // Each interpreter prefix the `/^python3?\s+/` and `/^node\s+/`
    // regexes match. Iterating instead of duplicating three near-
    // identical test bodies.
    for (const cmd of [
      "node ./script.js",
      "python ./script.py",
      "python3 ./script.py",
      "  node ./script.js", // leading whitespace tolerated
    ]) {
      it(`flags hasNodeOrPythonInRunShell on \`${cmd.trim()}\``, function () {
        const data = walkResults({
          specs: [
            {
              tests: [
                {
                  contexts: [
                    { steps: [{ runShell: { command: cmd } }] },
                  ],
                },
              ],
            },
          ],
        });
        expect(data.hasNodeOrPythonInRunShell).to.equal(true);
      });
    }

    it("does NOT flag hasNodeOrPythonInRunShell on python2 or unrelated commands", function () {
      // The implementation only matches `python` and `python3`, not
      // `python2` (EOL since 2020) and certainly not unrelated tools.
      for (const cmd of ["python2 ./old.py", "deno run ./x.ts", "rm -rf /"]) {
        const data = walkResults({
          specs: [
            {
              tests: [
                {
                  contexts: [
                    { steps: [{ runShell: { command: cmd } }] },
                  ],
                },
              ],
            },
          ],
        });
        expect(data.hasNodeOrPythonInRunShell, cmd).to.equal(false);
      }
    });

    it("returns empty data on null / malformed results", function () {
      const data = walkResults(null);
      expect(data.usedStepTypes.size).to.equal(0);
      expect(data.usedBrowserContexts.size).to.equal(0);
      expect(data.producedScreenshots).to.equal(false);
      expect(data.usedCustomAssertions).to.equal(false);
      expect(data.usedRetry).to.equal(false);
      expect(data.failedTransientRequest).to.equal(false);
    });

    it("usedCustomAssertions is true only for a source:'custom' assertion record", function () {
      // Implicit-only records must NOT count (every step has those).
      const implicitOnly = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: "x", assertions: [{ source: "implicit", result: "PASS" }] },
        ] }] }] }],
      });
      expect(implicitOnly.usedCustomAssertions).to.equal(false);
      // A custom record counts.
      const custom = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: "x", assertions: [
            { source: "implicit", result: "PASS" },
            { source: "custom", result: "PASS" },
          ] },
        ] }] }] }],
      });
      expect(custom.usedCustomAssertions).to.equal(true);
    });

    it("usedRetry is true when any routing handler carries a retry entry", function () {
      // Detection iterates all four handler keys, not just onFail.
      for (const key of ["onPass", "onFail", "onWarning", "onSkip"]) {
        const data = walkResults({
          specs: [{ tests: [{ contexts: [{ steps: [
            { find: "Submit", [key]: [{ retry: { limit: 2 } }] },
          ] }] }] }],
        });
        expect(data.usedRetry, `retry in ${key}`).to.equal(true);
      }
      // A non-retry handler (continue/stop/goToStep) does not count.
      const noRetry = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { find: "Submit", onFail: [{ continue: true }] },
        ] }] }] }],
      });
      expect(noRetry.usedRetry).to.equal(false);
    });

    it("failedTransientRequest is true only for a FAILed request with a 429/5xx status", function () {
      // httpRequest FAILed with a 429 -> transient.
      const http429 = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { httpRequest: "x", result: "FAIL", outputs: { response: { statusCode: 429 } } },
        ] }] }] }],
      });
      expect(http429.failedTransientRequest).to.equal(true);
      // checkLink FAILed with a 503 -> transient.
      const link503 = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { checkLink: "x", result: "FAIL", outputs: { statusCode: 503 } },
        ] }] }] }],
      });
      expect(link503.failedTransientRequest).to.equal(true);
      // A 404 is NOT transient (retry won't help) -> excluded.
      const http404 = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { httpRequest: "x", result: "FAIL", outputs: { response: { statusCode: 404 } } },
        ] }] }] }],
      });
      expect(http404.failedTransientRequest).to.equal(false);
      // A PASSing request (even a 200) does not count.
      const passed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { httpRequest: "x", result: "PASS", outputs: { response: { statusCode: 200 } } },
        ] }] }] }],
      });
      expect(passed.failedTransientRequest).to.equal(false);
      // A FAILed non-request step (runShell) does not count.
      const failedShell = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: "exit 1", result: "FAIL" },
        ] }] }] }],
      });
      expect(failedShell.failedTransientRequest).to.equal(false);
    });

    it("failedRunShellWithoutShell is true only for a FAILed runShell step with no explicit shell", function () {
      // FAILed object-form runShell without a shell field -> true.
      const failedNoShell = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: { command: "dir" }, result: "FAIL" },
        ] }] }] }],
      });
      expect(failedNoShell.failedRunShellWithoutShell).to.equal(true);
      // FAILed string-shorthand runShell (no shell possible) -> true.
      const failedShorthand = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: "dir", result: "FAIL" },
        ] }] }] }],
      });
      expect(failedShorthand.failedRunShellWithoutShell).to.equal(true);
      // FAILed runShell WITH an explicit shell -> the author already chose;
      // the hint has nothing to teach.
      const failedWithShell = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: { command: "dir", shell: "cmd" }, result: "FAIL" },
        ] }] }] }],
      });
      expect(failedWithShell.failedRunShellWithoutShell).to.equal(false);
      // PASSing runShell -> false.
      const passed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { runShell: "echo hi", result: "PASS" },
        ] }] }] }],
      });
      expect(passed.failedRunShellWithoutShell).to.equal(false);
      // FAILed non-runShell step -> false.
      const other = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { find: "Submit", result: "FAIL" },
        ] }] }] }],
      });
      expect(other.failedRunShellWithoutShell).to.equal(false);
    });

    it("ANNOTATION_TARGET_MISSING still matches the messages geometry actually produces", async function () {
      // The hint reads a message rather than importing from core, so a reword
      // in geometry.ts would silence it with nothing failing. Drive both real
      // failure shapes and assert the pattern still catches them.
      const driver = {
        async $$() {
          return [];
        },
      };
      const { errors: allErrors } = await resolveAnnotationRects({
        config: {},
        annotations: [
          { type: "blur", target: { selector: ".nope", timeout: 50 }, all: true },
        ],
        driver,
        canvas: { width: 800, height: 600 },
        scale: 1,
      });
      expect(allErrors).to.have.lengthOf(1);
      expect(ANNOTATION_TARGET_MISSING.test(allErrors[0])).to.equal(true);

      // The single-element form goes through findElement, whose message
      // differs ("the element" vs "any element") — both must match.
      const { errors: singleErrors } = await resolveAnnotationRects({
        config: {},
        annotations: [
          { type: "outline", target: { selector: ".nope", timeout: 50 } },
        ],
        driver,
        canvas: { width: 800, height: 600 },
        scale: 1,
      });
      expect(singleErrors).to.have.lengthOf(1);
      expect(ANNOTATION_TARGET_MISSING.test(singleErrors[0])).to.equal(true);
    });

    it("failedAnnotationTargetWithoutTimeout is true only when an annotation target went missing and asked for no extra time", function () {
      const missing =
        'Couldn\'t resolve every annotation target. Couldn\'t find the element to annotate: {"elementTestId":"late-panel"}.';

      // An annotate step whose target never resolved, with no timeout asked
      // for -> the author can buy more time. True.
      const annotateFailed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: { add: [{ outline: { selector: "#late" } }] },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(annotateFailed.failedAnnotationTargetWithoutTimeout).to.equal(true);

      // Same failure on a screenshot's own annotations — same field, same
      // advice.
      const screenshotFailed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            screenshot: { path: "a.png", annotations: [{ blur: ".secret" }] },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(screenshotFailed.failedAnnotationTargetWithoutTimeout).to.equal(
        true
      );

      // The author already set a timeout -> waiting longer is their call to
      // make again, not something to teach. False.
      const alreadyTimed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: {
              add: [{ outline: { selector: "#late", timeout: 20000 } }],
            },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(alreadyTimed.failedAnnotationTargetWithoutTimeout).to.equal(false);

      // An `update` target counts too — update re-resolves.
      const updateFailed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: { update: [{ id: "a", badge: { selector: "#late" } }] },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(updateFailed.failedAnnotationTargetWithoutTimeout).to.equal(true);

      // An annotate step that FAILed for an unrelated reason -> a timeout
      // wouldn't have helped, so suggesting one is noise. False.
      const otherFailure = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: { update: [{ id: "nope", outline: "#a" }] },
            result: "FAIL",
            resultDescription:
              "Couldn't update annotation `nope`: no annotation with that id is on screen. Add it first, or use `add` if you meant to create it.",
          },
        ] }] }] }],
      });
      expect(otherFailure.failedAnnotationTargetWithoutTimeout).to.equal(false);

      // A passing annotate step -> false.
      const passed = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          { annotate: { add: [{ outline: "#a" }] }, result: "PASS" },
        ] }] }] }],
      });
      expect(passed.failedAnnotationTargetWithoutTimeout).to.equal(false);

      // A `clear`-only step can FAIL with this message: renderLayer
      // re-resolves every SURVIVING annotation on each render, so an
      // annotation an earlier step added can go missing here. There's no
      // target in this step to put a timeout on, and the one that failed may
      // already have had one -> stay quiet.
      const clearOnly = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: { clear: ["b"] },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(clearOnly.failedAnnotationTargetWithoutTimeout).to.equal(false);

      // Position-anchored annotations resolve without a driver, so waiting
      // longer is meaningless -> stay quiet.
      const positionOnly = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: {
              add: [{ text: { position: "top-left" }, label: "Demo" }],
            },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(positionOnly.failedAnnotationTargetWithoutTimeout).to.equal(false);

      // A bare string target is element-anchored with nowhere to put a
      // timeout — exactly the case worth teaching -> fire.
      const stringTarget = walkResults({
        specs: [{ tests: [{ contexts: [{ steps: [
          {
            annotate: { add: [{ outline: "#late" }] },
            result: "FAIL",
            resultDescription: missing,
          },
        ] }] }] }],
      });
      expect(stringTarget.failedAnnotationTargetWithoutTimeout).to.equal(true);
    });
  });

  describe("readNpmScripts", function () {
    it("returns true when any script value contains doc-detective", function () {
      const root = makeTmpDir();
      try {
        fs.writeFileSync(
          path.join(root, "package.json"),
          JSON.stringify({
            scripts: { "test:docs": "doc-detective --logLevel info" },
          })
        );
        expect(readNpmScripts(root)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns false when no script mentions doc-detective", function () {
      const root = makeTmpDir();
      try {
        fs.writeFileSync(
          path.join(root, "package.json"),
          JSON.stringify({ scripts: { test: "mocha" } })
        );
        expect(readNpmScripts(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns false when package.json is missing or malformed", function () {
      const root = makeTmpDir();
      try {
        expect(readNpmScripts(root)).to.equal(false);
        fs.writeFileSync(path.join(root, "package.json"), "{ not json");
        expect(readNpmScripts(root)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    it("walks up to find a doc-detective script in a parent package.json", function () {
      // doc-detective run from a subdirectory should still see a
      // doc-detective script in the repo's root package.json.
      const root = makeTmpDir();
      try {
        fs.writeFileSync(
          path.join(root, "package.json"),
          JSON.stringify({
            scripts: { "test:docs": "doc-detective --logLevel info" },
          })
        );
        const subdir = path.join(root, "packages", "docs-site");
        fs.mkdirSync(subdir, { recursive: true });
        expect(readNpmScripts(subdir)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });
  });

  describe("gitignoreCovers / detectOutputDirGitignored", function () {
    it("matches a directory pattern with trailing slash", function () {
      expect(gitignoreCovers("doc-detective-output/\n", "doc-detective-output")).to.equal(true);
    });

    it("matches an exact directory name", function () {
      expect(gitignoreCovers("dist\n", "dist")).to.equal(true);
    });

    it("ignores comments and negation", function () {
      expect(gitignoreCovers("# dist\n!dist\n", "dist")).to.equal(false);
    });

    it("returns false when output is the cwd or absent and nothing is ignored", function () {
      const root = makeTmpDir();
      try {
        expect(detectOutputDirGitignored(root, ".")).to.equal(false);
        expect(detectOutputDirGitignored(root, "")).to.equal(false);
        expect(detectOutputDirGitignored(root, undefined)).to.equal(false);
      } finally {
        rmTmpDir(root);
      }
    });

    // ADR 01177: with outputDir ".", the run folders land in .doc-detective/,
    // so that's what .gitignore has to cover.
    it("checks .doc-detective/ when output is the cwd", function () {
      const root = makeTmpDir();
      try {
        fs.writeFileSync(path.join(root, ".gitignore"), ".doc-detective/\n");
        expect(detectOutputDirGitignored(root, ".")).to.equal(true);
        expect(detectOutputDirGitignored(root, "./")).to.equal(true);
        expect(detectOutputDirGitignored(root, root)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns true when output dir matches a .gitignore line", function () {
      const root = makeTmpDir();
      try {
        fs.writeFileSync(path.join(root, ".gitignore"), "node_modules\nbuild/\n");
        expect(detectOutputDirGitignored(root, "build")).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("relativizes absolute output paths before matching .gitignore", function () {
      // setConfig() resolves args.output to an absolute path; the matcher
      // must convert back to repo-relative before comparing against
      // .gitignore patterns or the hint never resolves to "ignored".
      const root = makeTmpDir();
      try {
        fs.writeFileSync(path.join(root, ".gitignore"), "doc-detective-output/\n");
        const absoluteOut = path.join(root, "doc-detective-output");
        expect(detectOutputDirGitignored(root, absoluteOut)).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("returns false when an absolute output is outside the gitignore root", function () {
      const root = makeTmpDir();
      const elsewhere = makeTmpDir();
      try {
        fs.writeFileSync(path.join(root, ".gitignore"), "build/\n");
        const absoluteOut = path.join(elsewhere, "build");
        expect(detectOutputDirGitignored(root, absoluteOut)).to.equal(false);
      } finally {
        rmTmpDir(root);
        rmTmpDir(elsewhere);
      }
    });
  });

  describe("detectManagedWdaProducts", function () {
    it("true only when a wda key dir holds a VALID products marker", function () {
      // A real dir (under the gitignored .tmp) because resolving the cache
      // root mkdirs it; the wda-level reads themselves are faked.
      const cacheRoot = path.join(process.cwd(), ".tmp", "hints-wda-cache");
      const wdaRoot = path.join(cacheRoot, "ios", "wda");
      const key = "xcode-16.4-16F6-driver-10.8.1";
      const keyDir = path.join(wdaRoot, key);
      const err = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });

      const withMarker = {
        readdirSync: () => [key, ".lock"],
        readFileSync: (p) => {
          if (p === path.join(keyDir, "products.json")) {
            return JSON.stringify({ key, driverVersion: "10.8.1" });
          }
          throw err();
        },
        // The layout-relative Runner app exists (marker validity requires it).
        existsSync: (p) => p.startsWith(keyDir + path.sep),
      };
      expect(
        detectManagedWdaProducts({ cacheDir: cacheRoot }, { fs: withMarker })
      ).to.equal(true);

      // Marker present but corrupt: must NOT suppress the hint — same
      // validity rule as the session locator (readProductsMarker).
      const corruptMarker = {
        readdirSync: () => [key, ".lock"],
        readFileSync: (p) => {
          if (p === path.join(keyDir, "products.json")) return "{not json";
          throw err();
        },
        existsSync: (p) => p.startsWith(keyDir + path.sep),
      };
      expect(
        detectManagedWdaProducts({ cacheDir: cacheRoot }, { fs: corruptMarker }),
        "a corrupt marker doesn't count as a completed prebuild"
      ).to.equal(false);

      const noMarker = {
        readdirSync: () => ["xcode-junk", ".lock"],
        readFileSync: () => {
          throw err();
        },
        existsSync: () => false,
      };
      expect(
        detectManagedWdaProducts({ cacheDir: cacheRoot }, { fs: noMarker })
      ).to.equal(false);

      const noDir = {
        readdirSync: () => {
          throw err();
        },
        readFileSync: () => {
          throw err();
        },
        existsSync: () => false,
      };
      expect(
        detectManagedWdaProducts({ cacheDir: cacheRoot }, { fs: noDir }),
        "missing cache dir degrades to false"
      ).to.equal(false);
    });
  });

  describe("parseNodeMajor", function () {
    it("extracts the major version", function () {
      expect(parseNodeMajor("20.11.0")).to.equal(20);
      expect(parseNodeMajor("18.0.0")).to.equal(18);
      expect(parseNodeMajor("v22.1.0")).to.equal(0); // we expect bare digits per process.versions.node shape
    });
    it("returns 0 on garbage input", function () {
      expect(parseNodeMajor("")).to.equal(0);
      expect(parseNodeMajor("nope")).to.equal(0);
    });
  });

  describe("buildHintContext", function () {
    it("composes all probes with no errors when nothing exists", async function () {
      const root = makeTmpDir();
      try {
        const ctx = await buildHintContext({
          cwd: root,
          isTTY: true,
          platform: "linux",
          adapters: [],
        });
        expect(ctx.gitRemoteUrl).to.equal(null);
        expect(ctx.isGitHubRepo).to.equal(false);
        expect(ctx.hasDocDetectiveWorkflow).to.equal(false);
        expect(ctx.isTTY).to.equal(true);
        expect(ctx.platform).to.equal("linux");
        expect(ctx.failedCount).to.equal(0);
        expect(ctx.totalSpecs).to.equal(0);
        expect(ctx.usedStepTypes).to.be.an.instanceof(Set);
        expect(ctx.agentDetections).to.deep.equal([]);
        expect(ctx.hasPackageJson).to.equal(false);
        expect(ctx.hasDocDetectiveNpmScript).to.equal(false);
        expect(ctx.outputDirGitignored).to.equal(false);
        expect(ctx.nodeMajor).to.be.a("number").and.greaterThan(0);
      } finally {
        rmTmpDir(root);
      }
    });

    it("flags isGitHubRepo when the remote is on github.com", async function () {
      const root = makeTmpDir();
      try {
        fs.mkdirSync(path.join(root, ".git"), { recursive: true });
        fs.writeFileSync(
          path.join(root, ".git", "config"),
          "[remote \"origin\"]\n\turl = git@github.com:foo/bar.git\n"
        );
        const ctx = await buildHintContext({
          cwd: root,
          isTTY: true,
          adapters: [],
        });
        expect(ctx.gitRemoteUrl).to.equal("git@github.com:foo/bar.git");
        expect(ctx.isGitHubRepo).to.equal(true);
      } finally {
        rmTmpDir(root);
      }
    });

    it("counts failures and totals from results.summary", async function () {
      const cwd = makeTmpDir();
      try {
        const ctx = await buildHintContext({
          cwd,
          adapters: [],
          results: {
            summary: {
              specs: { pass: 5, fail: 1 },
              tests: { pass: 10, fail: 2 },
              contexts: { pass: 11, fail: 2, skipped: 1 },
              steps: { pass: 30, fail: 3 },
            },
          },
        });
        expect(ctx.failedCount).to.equal(6);
        expect(ctx.totalSpecs).to.equal(6);
        expect(ctx.totalTests).to.equal(12);
        expect(ctx.totalContexts).to.equal(14);
        expect(ctx.totalSteps).to.equal(33);
      } finally {
        rmTmpDir(cwd);
      }
    });

    it("uses 0 for failedCount when results is missing or malformed", async function () {
      const cwd = makeTmpDir();
      try {
        const ctx1 = await buildHintContext({ cwd, results: null, adapters: [] });
        expect(ctx1.failedCount).to.equal(0);
        const ctx2 = await buildHintContext({ cwd, results: {}, adapters: [] });
        expect(ctx2.failedCount).to.equal(0);
        const ctx3 = await buildHintContext({
          cwd,
          results: { summary: { specs: "nope" } },
          adapters: [],
        });
        expect(ctx3.failedCount).to.equal(0);
      } finally {
        rmTmpDir(cwd);
      }
    });

    it("populates agentDetections from injected adapters", async function () {
      const cwd = makeTmpDir();
      const fakeAdapters = [
        {
          id: "alpha",
          displayName: "Alpha",
          detect: async () => ({ present: true, onPath: true, configPaths: {} }),
          supportsScopes: () => ["project"],
          getInstallState: async () => ({ installed: false }),
          install: async () => ({ adapterId: "alpha", scope: "project", action: "installed" }),
        },
        {
          id: "beta",
          displayName: "Beta",
          detect: async () => ({ present: false, onPath: false, configPaths: {} }),
          supportsScopes: () => ["project"],
          getInstallState: async () => ({ installed: false }),
          install: async () => ({ adapterId: "beta", scope: "project", action: "installed" }),
        },
        {
          id: "gamma",
          displayName: "Gamma",
          detect: async () => ({ present: true, onPath: true, configPaths: {} }),
          supportsScopes: () => ["project", "global"],
          getInstallState: async (scope) =>
            scope === "global" ? { installed: true } : { installed: false },
          install: async () => ({ adapterId: "gamma", scope: "project", action: "installed" }),
        },
      ];
      try {
        const ctx = await buildHintContext({
          cwd,
          adapters: fakeAdapters,
          agentProbeTimeoutMs: 0,
        });
        expect(ctx.agentDetections.map((d) => d.adapterId)).to.deep.equal([
          "alpha",
          "beta",
          "gamma",
        ]);
        expect(ctx.agentDetections.find((d) => d.adapterId === "alpha"))
          .to.include({ present: true, hasAdapterInstalled: false });
        expect(ctx.agentDetections.find((d) => d.adapterId === "beta"))
          .to.include({ present: false, hasAdapterInstalled: false });
        expect(ctx.agentDetections.find((d) => d.adapterId === "gamma"))
          .to.include({ present: true, hasAdapterInstalled: true });
      } finally {
        rmTmpDir(cwd);
      }
    });

    it("a hung adapter does not stall the post-run summary", async function () {
      const cwd = makeTmpDir();
      const hung = {
        id: "hung",
        displayName: "Hung",
        detect: () => new Promise(() => {}), // never resolves
        supportsScopes: () => ["project"],
        getInstallState: async () => ({ installed: false }),
        install: async () => ({ adapterId: "hung", scope: "project", action: "installed" }),
      };
      try {
        const start = Date.now();
        const ctx = await buildHintContext({
          cwd,
          adapters: [hung],
          agentProbeTimeoutMs: 50,
        });
        const elapsed = Date.now() - start;
        expect(elapsed).to.be.below(500); // way under the test timeout
        // Hung adapter is dropped (probeOneAdapter returned null).
        expect(ctx.agentDetections).to.deep.equal([]);
      } finally {
        rmTmpDir(cwd);
      }
    });

    describe("install-state probes (#1305)", function () {
      // A real CodexAdapter with the doc-detective skill already installed in
      // `cwd`, whose latest-version check is slow, as on a slow network.
      async function installedCodex(cwd, overrides = {}) {
        const { CodexAdapter, defaultCodexDeps } = await import("../dist/agents/adapters/codex.js");
        const skill = path.join(cwd, ".agents", "skills", "doc-detective-init", "SKILL.md");
        fs.mkdirSync(path.dirname(skill), { recursive: true });
        fs.writeFileSync(skill, "---\nname: doc-detective-init\nmetadata:\n  version: '2.1.4'\n---\n");
        const calls = { latest: 0, runOpts: [] };
        const adapter = new CodexAdapter({
          ...defaultCodexDeps(),
          homedir: () => path.join(cwd, "home"),
          cwd: () => cwd,
          run: async (_cmd, _args, opts) => {
            calls.runOpts.push(opts);
            return { stdout: "codex 1.0.0", stderr: "", exitCode: 0 };
          },
          fetchLatestVersion: async () => {
            calls.latest++;
            await new Promise((r) => setTimeout(r, 1500));
            return "2.1.4";
          },
          ...overrides,
        });
        return { adapter, calls };
      }

      it("reports an installed adapter as installed without waiting on the latest-version check", async function () {
        const cwd = makeTmpDir();
        try {
          const { adapter, calls } = await installedCodex(cwd);
          const ctx = await buildHintContext({ cwd, adapters: [adapter] });
          expect(ctx.agentDetections).to.deep.equal([
            { adapterId: "codex", displayName: "Codex", present: true, hasAdapterInstalled: true },
          ]);
          expect(calls.latest).to.equal(0);
        } finally {
          rmTmpDir(cwd);
        }
      });

      it("passes the hint probe timeout down to spawned probes, so none outlive it", async function () {
        const cwd = makeTmpDir();
        try {
          const { adapter, calls } = await installedCodex(cwd);
          await buildHintContext({ cwd, adapters: [adapter], agentProbeTimeoutMs: 300 });
          expect(calls.runOpts.length).to.be.above(0);
          for (const opts of calls.runOpts) expect(opts?.timeoutMs).to.equal(300);
        } finally {
          rmTmpDir(cwd);
        }
      });

      it("treats a timed-out install-state probe as unknown, so `installAgents` doesn't fire", async function () {
        const cwd = makeTmpDir();
        const slow = {
          id: "slow",
          displayName: "Slow",
          detect: async () => ({ present: true, onPath: true, configPaths: {} }),
          supportsScopes: () => ["project", "global"],
          getInstallState: (scope) =>
            scope === "project" ? new Promise(() => {}) : Promise.resolve({ installed: false }),
          install: async () => ({ adapterId: "slow", scope: "project", action: "installed" }),
        };
        try {
          const ctx = await buildHintContext({ cwd, adapters: [slow], agentProbeTimeoutMs: 50 });
          expect(ctx.agentDetections).to.deep.equal([]);
          const installAgents = HINTS.find((h) => h.id === "installAgents");
          expect(installAgents.when(ctx)).to.equal(false);
        } finally {
          rmTmpDir(cwd);
        }
      });
    });
  });
});

describe("hints/index (maybeShowHint)", function () {
  // Helper: minimal context override so we can drive the predicate path
  // independent of the real cwd / git / workflow probes.
  function ctxOverride(partial = {}) {
    return {
      config: {},
      results: null,
      isTTY: true,
      gitRemoteUrl: null,
      isGitHubRepo: false,
      hasDocDetectiveWorkflow: false,
      platform: "linux",
      failedCount: 0,
      ...partial,
    };
  }

  function captureLines() {
    const lines = [];
    return {
      lines,
      print: (line) => lines.push(line),
    };
  }

  const oneHint = [
    {
      id: "always",
      markdown: "**always** fires",
      when: () => true,
    },
  ];

  it("prints the hint with prefix on the same line for a single-line body", async function () {
    const cap = captureLines();
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: oneHint,
        contextOverride: ctxOverride(),
        random: () => 0,
        print: cap.print,
      }
    );
    // Single-line hint body collapses to two prints: a leading blank
    // and a combined prefix + body line. No footer.
    expect(cap.lines.length).to.equal(2);
    expect(cap.lines[0]).to.equal("");
    expect(cap.lines[1]).to.include("Hint:");
    expect(cap.lines[1]).to.include("always");
  });

  it("emits multi-line body as a second print after the prefix line", async function () {
    // Multi-line markdown should still keep its line shape — the
    // renderer's output goes through one print call after the prefix.
    const cap = captureLines();
    const multiLineHint = [
      {
        id: "multi",
        markdown: "first line\nsecond line\nthird line",
        when: () => true,
      },
    ];
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: multiLineHint,
        contextOverride: ctxOverride(),
        random: () => 0,
        print: cap.print,
      }
    );
    expect(cap.lines.length).to.equal(3); // blank, prefix+first, rest
    expect(cap.lines[0]).to.equal("");
    expect(cap.lines[1]).to.include("Hint:");
    expect(cap.lines[1]).to.include("first line");
    expect(cap.lines[2]).to.equal("second line\nthird line");
  });

  it("does not emit the 'Hide hints' footer", async function () {
    const cap = captureLines();
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: oneHint,
        contextOverride: ctxOverride(),
        random: () => 0,
        print: cap.print,
      }
    );
    for (const line of cap.lines) {
      expect(line).to.not.include("Hide hints");
    }
  });

  it("rule 1: skips when config.hints.enabled === false", async function () {
    const cap = captureLines();
    await maybeShowHint(
      { logLevel: "info", hints: { enabled: false } },
      null,
      { hints: oneHint, contextOverride: ctxOverride(), print: cap.print }
    );
    expect(cap.lines).to.deep.equal([]);
  });

  it("rule 2: skips when isTTY is false", async function () {
    const cap = captureLines();
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: oneHint,
        contextOverride: ctxOverride({ isTTY: false }),
        print: cap.print,
      }
    );
    expect(cap.lines).to.deep.equal([]);
  });

  it("rule 3: never prints a hint at any non-info logLevel", async function () {
    // silent / error / warning / debug all suppress the printed hint.
    // (debug additionally runs the predicate eval so error logs
    // surface; that's covered by the dedicated debug-eval test below.)
    for (const level of ["silent", "error", "warning", "debug"]) {
      const cap = captureLines();
      await maybeShowHint(
        { logLevel: level },
        null,
        { hints: oneHint, contextOverride: ctxOverride(), print: cap.print }
      );
      expect(cap.lines, `level=${level}`).to.deep.equal([]);
    }
  });

  it("rule 3 (debug): evaluates predicates so predicate errors can be logged", async function () {
    // Earlier versions returned at `logLevel !== "info"`, which meant
    // any `log(err, "debug", ...)` inside an error handler never
    // executed — predicate failures were unobservable even at debug.
    // The fix: run eval at debug too, just don't print. This test
    // proves the predicate is invoked at debug level.
    const cap = captureLines();
    let calls = 0;
    const trackingHint = {
      id: "always",
      markdown: "x",
      when: () => {
        calls += 1;
        return true;
      },
    };
    await maybeShowHint(
      { logLevel: "debug" },
      null,
      { hints: [trackingHint], contextOverride: ctxOverride(), print: cap.print }
    );
    expect(calls, "predicate was not evaluated at debug level").to.equal(1);
    expect(cap.lines, "should not print at debug level").to.deep.equal([]);
  });

  it("silent / error / warning: skip eval entirely (cheap path)", async function () {
    // At these levels the user has narrowed output to errors / nothing
    // — running eval (which costs file reads + agent probes) would be
    // wasted work. Predicates must NOT be called.
    for (const level of ["silent", "error", "warning"]) {
      let calls = 0;
      const trackingHint = {
        id: "always",
        markdown: "x",
        when: () => {
          calls += 1;
          return true;
        },
      };
      const cap = captureLines();
      await maybeShowHint(
        { logLevel: level },
        null,
        { hints: [trackingHint], contextOverride: ctxOverride(), print: cap.print }
      );
      expect(calls, `predicate ran at level=${level} but shouldn't have`).to.equal(0);
      expect(cap.lines, `printed at level=${level}`).to.deep.equal([]);
    }
  });

  it("rule 3: shows when logLevel is undefined (defaults to info)", async function () {
    const cap = captureLines();
    await maybeShowHint(
      {}, // no logLevel set
      null,
      { hints: oneHint, contextOverride: ctxOverride(), print: cap.print }
    );
    // Single-line oneHint: blank + prefix+body
    expect(cap.lines.length).to.equal(2);
  });

  it("rule 4: skips when no predicate matches", async function () {
    const cap = captureLines();
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: [{ id: "never", markdown: "x", when: () => false }],
        contextOverride: ctxOverride(),
        print: cap.print,
      }
    );
    expect(cap.lines).to.deep.equal([]);
  });

  it("rule 5: a throwing predicate is caught and the rest of the registry still runs", async function () {
    const cap = captureLines();
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: [
          { id: "boom", markdown: "x", when: () => { throw new Error("nope"); } },
          { id: "ok", markdown: "**ok**", when: () => true },
        ],
        contextOverride: ctxOverride(),
        random: () => 0,
        print: cap.print,
      }
    );
    expect(cap.lines.length).to.equal(2);
    // Prefix+body line carries the surviving hint's content.
    expect(cap.lines[1]).to.include("ok");
  });

  it("does not throw if Math.random returns 1 (boundary)", async function () {
    const cap = captureLines();
    // Math.random() < 1 always per spec, but be defensive.
    await maybeShowHint(
      { logLevel: "info" },
      null,
      {
        hints: oneHint,
        contextOverride: ctxOverride(),
        random: () => 0.9999999,
        print: cap.print,
      }
    );
    expect(cap.lines.length).to.equal(2);
  });

  it("never throws even if a print call throws", async function () {
    let threw = false;
    try {
      await maybeShowHint(
        { logLevel: "info" },
        null,
        {
          hints: oneHint,
          contextOverride: ctxOverride(),
          print: () => { throw new Error("boom"); },
        }
      );
    } catch {
      threw = true;
    }
    expect(threw).to.equal(false);
  });
});

// Helper to build a baseline HintContext for predicate tests. Override
// only the fields that matter for the hint under test.
function fakeCtx(partial = {}) {
  return {
    config: {},
    results: null,
    isTTY: true,
    gitRemoteUrl: null,
    isGitHubRepo: false,
    hasDocDetectiveWorkflow: false,
    platform: "linux",
    failedCount: 0,
    configPath: ".doc-detective.json",
    totalSpecs: 0,
    totalTests: 0,
    totalContexts: 0,
    totalSteps: 0,
    usedStepTypes: new Set(),
    usedBrowserContexts: new Set(),
    producedScreenshots: false,
    usedAnnotations: false,
    producedAutoScreenshots: false,
    producedRecordings: false,
    usedSelectorOnlyFinds: false,
    agentDetections: [],
    hasPackageJson: true,
    hasDocDetectiveNpmScript: true,
    outputDirGitignored: true,
    nodeMajor: 24,
    maskedNonSecretNames: new Set(),
    hasRelativeUrls: false,
    hasCurlInRunShell: false,
    hasNodeOrPythonInRunShell: false,
    recordingSerialized: false,
    usedCustomAssertions: false,
    usedRetry: false,
    failedTransientRequest: false,
    failedRunShellWithoutShell: false,
    ranIosContexts: false,
    hasManagedWdaProducts: false,
    hasStaleRecordings: false,
    viewportFloored: false,
    ranMobileContexts: false,
    newFailureWithGeneratedTestId: false,
    guessedNarrationWords: new Set(),
    ...partial,
  };
}

function markdownOf(hint) {
  return typeof hint.markdown === "function"
    ? hint.markdown(fakeCtx({ maskedNonSecretNames: new Set(["BASE_URL"]) }))
    : hint.markdown;
}

function findHint(id) {
  const hint = HINTS.find((h) => h.id === id);
  if (!hint) throw new Error(`hint not found: ${id}`);
  return hint;
}

describe("useMobilePlatforms hint", function () {
  // A desktop browser can't shrink its window below ~500px, so a requested
  // mobile viewport renders wider. The realized size rides in the startSurface
  // step's `outputs.viewport`, which is the signal here.
  const floored = {
    specs: [
      {
        tests: [
          {
            contexts: [
              {
                steps: [
                  {
                    startSurface: { browser: "chrome" },
                    outputs: {
                      viewport: {
                        requested: { width: 375, height: 812 },
                        actual: { width: 501, height: 813 },
                      },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };

  it("walkResults detects a floored viewport (single-surface form)", function () {
    expect(walkResults(floored).viewportFloored).to.equal(true);
  });

  it("walkResults detects a floored viewport in the startSurface array form", function () {
    const arrayForm = {
      specs: [
        {
          tests: [
            {
              contexts: [
                {
                  steps: [
                    {
                      startSurface: [{ browser: "chrome" }],
                      outputs: {
                        surfaces: [
                          {
                            outputs: {
                              viewport: {
                                requested: { width: 375 },
                                actual: { width: 501 },
                              },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(walkResults(arrayForm).viewportFloored).to.equal(true);
  });

  it("walkResults does not flag a viewport realized exactly", function () {
    const exact = JSON.parse(JSON.stringify(floored));
    exact.specs[0].tests[0].contexts[0].steps[0].outputs.viewport.actual = {
      width: 375,
      height: 812,
    };
    expect(walkResults(exact).viewportFloored).to.equal(false);
  });

  it("walkResults does not flag a within-tolerance delta (scrollbar)", function () {
    const near = JSON.parse(JSON.stringify(floored));
    near.specs[0].tests[0].contexts[0].steps[0].outputs.viewport.actual = {
      width: 380,
      height: 812,
    };
    expect(walkResults(near).viewportFloored).to.equal(false);
  });

  it("walkResults does not flag a viewport that rendered SMALLER than requested", function () {
    // Only a floor (rendered larger than requested) is the mobile-testing
    // signal; a smaller render isn't the browser refusing to shrink.
    const smaller = JSON.parse(JSON.stringify(floored));
    smaller.specs[0].tests[0].contexts[0].steps[0].outputs.viewport.actual = {
      width: 300,
      height: 812,
    };
    expect(walkResults(smaller).viewportFloored).to.equal(false);
  });

  it("walkResults flags a HEIGHT-only floor (the mobile advice applies to either axis)", function () {
    // A minimum window HEIGHT can floor a short viewport just as a minimum
    // width floors a narrow one; the hint (test on a mobile platform) applies
    // either way, so the signal fires for a height-only floor too.
    const heightFloor = JSON.parse(JSON.stringify(floored));
    heightFloor.specs[0].tests[0].contexts[0].steps[0].outputs.viewport = {
      requested: { height: 300 },
      actual: { height: 500 },
    };
    expect(walkResults(heightFloor).viewportFloored).to.equal(true);

    const hint = findHint("useMobilePlatforms");
    expect(
      hint.when(fakeCtx({ viewportFloored: true, ranMobileContexts: false }))
    ).to.equal(true);
  });

  it("walkResults detects a floored CONTEXT-level viewport via the runner's stamp", function () {
    // A context-level `browser.viewport` has no step output, so the runner
    // stamps `context.viewportFloored`. This is the article's own scenario.
    const stamped = {
      specs: [
        {
          tests: [
            {
              contexts: [
                {
                  browser: { name: "chrome" },
                  viewportFloored: true,
                  steps: [],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(walkResults(stamped).viewportFloored).to.equal(true);
  });

  it("walkResults leaves viewportFloored false for an unstamped context", function () {
    const plain = {
      specs: [
        {
          tests: [{ contexts: [{ browser: { name: "chrome" }, steps: [] }] }],
        },
      ],
    };
    expect(walkResults(plain).viewportFloored).to.equal(false);
  });

  it("walkResults detects android and ios device contexts (ranMobileContexts)", function () {
    const mk = (platform) => ({
      specs: [
        {
          tests: [{ contexts: [{ device: { platform }, steps: [] }] }],
        },
      ],
    });
    expect(walkResults(mk("android")).ranMobileContexts).to.equal(true);
    expect(walkResults(mk("ios")).ranMobileContexts).to.equal(true);
    expect(walkResults(mk("windows")).ranMobileContexts).to.equal(false);
    expect(walkResults(floored).ranMobileContexts).to.equal(false);
  });

  it("fires when a viewport was floored and no mobile platform ran", function () {
    const hint = findHint("useMobilePlatforms");
    expect(hint.when(fakeCtx({ viewportFloored: true }))).to.equal(true);
  });

  it("does not fire when no viewport was floored", function () {
    const hint = findHint("useMobilePlatforms");
    expect(hint.when(fakeCtx({ viewportFloored: false }))).to.equal(false);
  });

  it("does not fire when the run already used a mobile platform", function () {
    const hint = findHint("useMobilePlatforms");
    expect(
      hint.when(fakeCtx({ viewportFloored: true, ranMobileContexts: true }))
    ).to.equal(false);
  });

  it("is a current-run-problem hint (priority 20)", function () {
    expect(findHint("useMobilePlatforms").priority).to.equal(20);
  });

  it("recommends the android/ios platforms in its body", function () {
    const md = findHint("useMobilePlatforms").markdown;
    expect(md).to.match(/android/);
    expect(md).to.match(/ios/);
  });

  it("uses the same floor tolerance as the runner's viewport warning", async function () {
    // hints/ deliberately doesn't import core/utils (which pulls axios and the
    // runtime stack), so the tolerance is duplicated. This test is the guard
    // against the two drifting apart: the hint must fire exactly when the
    // runner warned.
    const { VIEWPORT_TOLERANCE_PX } = await import("../dist/core/utils.js");
    expect(VIEWPORT_FLOOR_TOLERANCE_PX).to.equal(VIEWPORT_TOLERANCE_PX);
  });
});

// ADR 01244: editing a test without a `testId` changes its generated ID, so the
// comparison reads its failure as new.
describe("setStableTestIds hint", function () {
  const run = (testId, failureStatus) => ({
    specs: [{ specId: "s", tests: [{ testId, contexts: [null, { contextId: "c", result: "FAIL", failureStatus }] }] }],
  });

  it("walkResults flags a new failure only on a generated test ID", function () {
    expect(walkResults(run("s~1a2b3c4d", "new")).newFailureWithGeneratedTestId).to.equal(true);
    expect(walkResults(run("s~1a2b3c4d-2", "new")).newFailureWithGeneratedTestId).to.equal(true);
    expect(walkResults(run("install", "new")).newFailureWithGeneratedTestId).to.equal(false);
    expect(walkResults(run("e2e~smoke", "new")).newFailureWithGeneratedTestId).to.equal(false);
    expect(walkResults(run("s~1a2b3c4d", "existing")).newFailureWithGeneratedTestId).to.equal(false);
    expect(walkResults(run("s~1a2b3c4d", undefined)).newFailureWithGeneratedTestId).to.equal(false);
    expect(walkResults({ specs: [{ tests: [{ contexts: [{ failureStatus: "new" }] }] }] }).newFailureWithGeneratedTestId).to.equal(false);
  });

  it("buildHintContext carries the signal", async function () {
    const ctx = await buildHintContext({ results: run("s~1a2b3c4d", "new"), adapters: [] });
    expect(ctx.newFailureWithGeneratedTestId).to.equal(true);
  });

  it("fires on the signal, and not without it", function () {
    const hint = findHint("setStableTestIds");
    expect(hint.when(fakeCtx({ newFailureWithGeneratedTestId: true }))).to.equal(true);
    expect(hint.when(fakeCtx({ newFailureWithGeneratedTestId: false }))).to.equal(false);
  });

  it("is a current-run-problem hint (priority 20) that names `testId` and links the docs", function () {
    const hint = findHint("setStableTestIds");
    expect(hint.priority).to.equal(20);
    expect(hint.markdown).to.include("`testId`");
    expect(hint.markdown).to.include(
      "https://docs.doc-detective.com/docs/ci/reporters-and-artifacts#compare-with-an-earlier-run"
    );
  });
});

describe("hints/index pickByPriority + priorityWeight", function () {
  it("returns the only hint when there is exactly one eligible", function () {
    const h = { id: "x", markdown: "x", when: () => true, priority: 50 };
    expect(pickByPriority([h], () => 0).id).to.equal("x");
  });

  it("priorityWeight maps tiers to the documented 5:4:3:2:1 ramp", function () {
    expect(priorityWeight(10)).to.equal(5);
    expect(priorityWeight(20)).to.equal(4);
    expect(priorityWeight(30)).to.equal(3);
    expect(priorityWeight(40)).to.equal(2);
    expect(priorityWeight(50)).to.equal(1);
    // Off-band values clamp.
    expect(priorityWeight(0)).to.equal(5);
    expect(priorityWeight(100)).to.equal(1);
    // Undefined falls through to the default tier (50).
    expect(priorityWeight(undefined)).to.equal(1);
  });

  it("biases toward lower-priority tiers without filtering them out", function () {
    // The old algorithm filtered hard to the lowest tier — the
    // priority-10 hint always won. The new weighted algorithm gives
    // lower tiers a chance: at random=0.99 (drawing from the tail of
    // the weighted distribution) a lower-tier hint can be picked.
    const onboarding = { id: "a", markdown: "a", when: () => true, priority: 10 };
    const advanced = { id: "b", markdown: "b", when: () => true, priority: 50 };
    // Weights: onboarding=5, advanced=1, total=6. r=0 → pick first
    // (onboarding, 5/6 of the range). r=0.99 → consumes 5.94 of the
    // weight space, the last 0.06 lands in the advanced bucket.
    expect(pickByPriority([onboarding, advanced], () => 0).id).to.equal("a");
    expect(pickByPriority([onboarding, advanced], () => 0.99).id).to.equal("b");
  });

  it("respects total weight across many eligible hints", function () {
    // Three tiers represented. Total weight = 5 + 3 + 1 = 9.
    // r=0 → first eligible (tier-10, weight 5)
    // r=5/9 (just past 5) → second eligible (tier-30, weight 3)
    // r=8/9 (just past 8) → third eligible (tier-50, weight 1)
    const tier10 = { id: "ten", markdown: "x", when: () => true, priority: 10 };
    const tier30 = { id: "thirty", markdown: "x", when: () => true, priority: 30 };
    const tier50 = { id: "fifty", markdown: "x", when: () => true, priority: 50 };
    const eligible = [tier10, tier30, tier50];
    expect(pickByPriority(eligible, () => 0).id).to.equal("ten");
    expect(pickByPriority(eligible, () => 0.6).id).to.equal("thirty");
    expect(pickByPriority(eligible, () => 0.95).id).to.equal("fifty");
  });

  it("treats missing priority as the default (weight 1)", function () {
    const noPriority = { id: "a", markdown: "a", when: () => true };
    const fallback = { id: "b", markdown: "b", when: () => true, priority: 50 };
    // Both are weight 1 → 50/50 split.
    expect(["a", "b"]).to.include(
      pickByPriority([noPriority, fallback], () => 0).id
    );
    expect(["a", "b"]).to.include(
      pickByPriority([noPriority, fallback], () => 0.99).id
    );
  });
});

// The ```json block a hint prints for users to copy.
function jsonSampleOf(id) {
  const m = markdownOf(findHint(id)).match(/```json\n([\s\S]*?)\n```/);
  if (!m) throw new Error(`no json sample in hint: ${id}`);
  return JSON.parse(m[1]);
}

describe("hints/hints (copyable samples run as printed)", function () {
  this.timeout(30000);

  it("useRunCodeStep names a built-in runCode language", function () {
    const { runCode } = jsonSampleOf("useRunCodeStep");
    expect(resolveLanguage(runCode.language), runCode.language).to.not.equal(null);
  });

  it("useHttpRequestStep's body assertion passes against a matching response", async function () {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
    });
    await new Promise((resolve) => server.listen(0, resolve));
    try {
      const sample = jsonSampleOf("useHttpRequestStep");
      sample.httpRequest.url = `http://localhost:${server.address().port}/health`;
      const result = await httpRequest({ config: { logLevel: "silent" }, step: sample });
      expect(result.status, result.description).to.equal("PASS");
    } finally {
      server.close();
    }
  });
});

describe("hints/hints (registry)", function () {
  it("every hint has stable id, body, predicate, and a numeric priority when set", function () {
    const ids = new Set();
    // Ids are camelCase, matching the convention used everywhere else
    // in the project (step names like `goTo`, config fields like
    // `concurrentRunners`). No hyphens, no underscores. The regex
    // rejects ids with `-` so the convention can't drift on a future
    // hint addition.
    for (const h of HINTS) {
      expect(h.id, `bad id shape: ${h.id}`)
        .to.be.a("string")
        .and.match(/^[a-z][a-zA-Z0-9]*$/);
      expect(ids.has(h.id), `duplicate id: ${h.id}`).to.equal(false);
      ids.add(h.id);
      // A function body renders from the run's context.
      expect(markdownOf(h)).to.be.a("string").and.have.length.greaterThan(0);
      expect(h.when).to.be.a("function");
      if (h.priority !== undefined) expect(h.priority).to.be.a("number");
    }
  });

  it("no hint links to the bare doc-detective.com host", function () {
    // doc-detective.com redirects to the docs home and drops the path, so a
    // deep link there lands on the wrong page. Docs live on the docs. subdomain.
    for (const h of HINTS) {
      for (const [, url] of markdownOf(h).matchAll(/\]\((https?:[^)]+)\)/g)) {
        expect(new URL(url).host, `${h.id}: ${url}`).to.not.match(
          /^(www\.)?doc-detective\.com$/
        );
      }
    }
  });

  it("every registry hint has a dedicated predicate test", function () {
    // Replaces a hardcoded `expect(HINTS.length).to.equal(N)`. That count was
    // a magic number that collided across concurrent PRs: two branches that
    // each add a hint both bump N to the same value and merge without conflict
    // (identical edits), leaving the registry one ahead of the assertion — a
    // red main that also fails the release gate. It happened three times while
    // landing screenshot annotations.
    //
    // The count was only ever a weak proxy for the real invariant: every hint
    // should be exercised by a test. Assert that directly — each registry id
    // must appear as a `findHint("<id>")` call in this file. Adding a hint now
    // requires adding its test (no shared number to collide), and it's more
    // meaningful: an untested hint can't slip in. Accidental *deletion* is
    // caught independently — each hint's own predicate test calls
    // `findHint`, which returns undefined for a missing hint and throws.
    const testSource = fs.readFileSync(__filename).toString();
    for (const h of HINTS) {
      expect(
        testSource.includes(`findHint("${h.id}")`),
        `hint "${h.id}" has no findHint("${h.id}") test — add one`
      ).to.equal(true);
    }
  });

  it("entries are sorted alphabetically by id", function () {
    const ids = HINTS.map((h) => h.id);
    const sorted = [...ids].sort();
    expect(ids).to.deep.equal(sorted);
  });

  // ----- optimization & advanced (priority 50) -----

  it("prebuildWebDriverAgent: fires when an iOS context ran without managed WDA products", function () {
    const h = findHint("prebuildWebDriverAgent");
    expect(h.priority).to.equal(50);
    // The build's time depends on the host, so the hint names no figure (#1008).
    expect(h.markdown).to.include("which can take several minutes.");
    expect(h.markdown).to.not.match(/\d+ minutes/);
    expect(
      h.when(fakeCtx({ ranIosContexts: true, hasManagedWdaProducts: false }))
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ ranIosContexts: true, hasManagedWdaProducts: true })),
      "already prebuilt — no nudge"
    ).to.equal(false);
    expect(
      h.when(fakeCtx({ ranIosContexts: false, hasManagedWdaProducts: false })),
      "no iOS contexts this run — no nudge"
    ).to.equal(false);
  });

  // ----- onboarding (priority 10) -----

  it("installGithubAction: fires on a github repo with no workflow", function () {
    const h = findHint("installGithubAction");
    expect(h.when(fakeCtx({ isGitHubRepo: true, hasDocDetectiveWorkflow: false }))).to.equal(true);
    expect(h.when(fakeCtx({ isGitHubRepo: true, hasDocDetectiveWorkflow: true }))).to.equal(false);
    expect(h.when(fakeCtx({ isGitHubRepo: false }))).to.equal(false);
  });

  it("addConfigFile: fires when no config file is loaded", function () {
    const h = findHint("addConfigFile");
    expect(h.when(fakeCtx({ configPath: null }))).to.equal(true);
    expect(h.when(fakeCtx({ configPath: ".doc-detective.json" }))).to.equal(false);
  });

  it("addConfigFile: points $schema at this repo's config schema, not the archived common repo", function () {
    const h = findHint("addConfigFile");
    expect(h.markdown).to.include(
      "https://raw.githubusercontent.com/doc-detective/doc-detective/main/src/common/src/schemas/src_schemas/config_v3.schema.json"
    );
    expect(h.markdown).to.not.include("doc-detective/common/refs/heads/main");
  });

  it("addNpmScript: fires only when package.json exists and lacks a doc-detective script", function () {
    const h = findHint("addNpmScript");
    // package.json exists, no doc-detective script -> fire
    expect(
      h.when(
        fakeCtx({ hasPackageJson: true, hasDocDetectiveNpmScript: false })
      )
    ).to.equal(true);
    // package.json exists with a doc-detective script -> skip
    expect(
      h.when(
        fakeCtx({ hasPackageJson: true, hasDocDetectiveNpmScript: true })
      )
    ).to.equal(false);
    // No package.json -> non-Node project, never hint
    expect(
      h.when(
        fakeCtx({ hasPackageJson: false, hasDocDetectiveNpmScript: false })
      )
    ).to.equal(false);
  });

  it("gitignoreOutputDir: fires when the output isn't ignored, including .doc-detective/ for '.'", function () {
    const h = findHint("gitignoreOutputDir");
    expect(
      h.when(fakeCtx({ config: { outputDir: "out" }, outputDirGitignored: false }))
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ config: { outputDir: "out" }, outputDirGitignored: true }))
    ).to.equal(false);
    expect(
      h.when(fakeCtx({ config: { outputDir: "." }, outputDirGitignored: false }))
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ config: { outputDir: "." }, outputDirGitignored: true }))
    ).to.equal(false);
    expect(h.markdown).to.include('echo ".doc-detective/" >> .gitignore');
  });

  // ADR 01177: screenshots and recordings are on by default, so there's no
  // feature to discover.
  it("drops the enableAutoScreenshot and enableAutoRecord hints", function () {
    expect(HINTS.find((h) => h.id === "enableAutoScreenshot")).to.equal(undefined);
    expect(HINTS.find((h) => h.id === "enableAutoRecord")).to.equal(undefined);
  });

  it("installAgents: fires when ANY present agent lacks the adapter (over-promote)", function () {
    const h = findHint("installAgents");
    // One present agent, no adapter -> fire
    expect(
      h.when(
        fakeCtx({
          agentDetections: [
            { adapterId: "a", displayName: "A", present: true, hasAdapterInstalled: false },
          ],
        })
      )
    ).to.equal(true);
    // Mixed: A has adapter, B does not -> still fire (B is missing it)
    expect(
      h.when(
        fakeCtx({
          agentDetections: [
            { adapterId: "a", displayName: "A", present: true, hasAdapterInstalled: true },
            { adapterId: "b", displayName: "B", present: true, hasAdapterInstalled: false },
          ],
        })
      )
    ).to.equal(true);
    // Both present agents have the adapter -> skip
    expect(
      h.when(
        fakeCtx({
          agentDetections: [
            { adapterId: "a", displayName: "A", present: true, hasAdapterInstalled: true },
            { adapterId: "b", displayName: "B", present: true, hasAdapterInstalled: true },
          ],
        })
      )
    ).to.equal(false);
    // No agents present -> skip
    expect(h.when(fakeCtx({ agentDetections: [] }))).to.equal(false);
    // Agent recorded but not present (adapterId in registry but absent on machine) -> skip
    expect(
      h.when(
        fakeCtx({
          agentDetections: [
            { adapterId: "a", displayName: "A", present: false, hasAdapterInstalled: false },
          ],
        })
      )
    ).to.equal(false);
  });

  // ----- current-run problems (priority 20) -----

  it("enableDebugLog: fires only when failedCount > 0", function () {
    const h = findHint("enableDebugLog");
    expect(h.when(fakeCtx({ failedCount: 0 }))).to.equal(false);
    expect(h.when(fakeCtx({ failedCount: 3 }))).to.equal(true);
    // ADR 01195: hints name the current flag, not the deprecated --logLevel.
    expect(h.markdown).to.include("doc-detective --log-level debug");
    expect(h.markdown).to.not.include("--logLevel");
  });

  it("useDebugFlag: fires only when run failed", function () {
    const h = findHint("useDebugFlag");
    expect(h.when(fakeCtx({ failedCount: 2 }))).to.equal(true);
    expect(h.when(fakeCtx({ failedCount: 0 }))).to.equal(false);
  });

  it("useRecordStepOnFailure: fires only on failure with a browser run and no recordings produced", function () {
    const h = findHint("useRecordStepOnFailure");
    expect(
      h.when(
        fakeCtx({
          failedCount: 1,
          producedRecordings: false,
          usedBrowserContexts: new Set(["chrome"]),
        })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          failedCount: 1,
          producedRecordings: true,
          usedBrowserContexts: new Set(["chrome"]),
        })
      )
    ).to.equal(false);
    expect(h.when(fakeCtx({ failedCount: 0 }))).to.equal(false);
  });

  it("useStableFindingPatterns: fires only on failure with selector-only finds", function () {
    const h = findHint("useStableFindingPatterns");
    expect(
      h.when(fakeCtx({ failedCount: 2, usedSelectorOnlyFinds: true }))
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ failedCount: 2, usedSelectorOnlyFinds: false }))
    ).to.equal(false);
    expect(
      h.when(fakeCtx({ failedCount: 0, usedSelectorOnlyFinds: true }))
    ).to.equal(false);
  });

  it("useDryRunToDebugNoTests: fires when specs found but tests = 0", function () {
    const h = findHint("useDryRunToDebugNoTests");
    expect(h.when(fakeCtx({ totalSpecs: 5, totalTests: 0 }))).to.equal(true);
    expect(h.when(fakeCtx({ totalSpecs: 5, totalTests: 5 }))).to.equal(false);
    expect(h.when(fakeCtx({ totalSpecs: 0, totalTests: 0 }))).to.equal(false);
  });

  it("upgradeNodeVersion: fires when nodeMajor < 24 (and nonzero)", function () {
    const h = findHint("upgradeNodeVersion");
    expect(h.when(fakeCtx({ nodeMajor: 22 }))).to.equal(true);
    // Node 23 is in the < 24 range too — included as a regression
    // anchor so the hint body's "23 or older" stays in sync with the
    // predicate. If the predicate ever narrows to < 23, this test
    // should be updated alongside the hint markdown.
    expect(h.when(fakeCtx({ nodeMajor: 23 }))).to.equal(true);
    expect(h.when(fakeCtx({ nodeMajor: 24 }))).to.equal(false);
    expect(h.when(fakeCtx({ nodeMajor: 26 }))).to.equal(false);
    expect(h.when(fakeCtx({ nodeMajor: 0 }))).to.equal(false);
  });

  // ----- output & reporting (priority 30) -----

  it("tryHtmlReporter: fires only when html is not already configured", function () {
    const h = findHint("tryHtmlReporter");
    expect(h.when(fakeCtx({ config: { reporters: ["terminal", "json"] } }))).to.equal(true);
    expect(h.when(fakeCtx({ config: { reporters: ["terminal", "html"] } }))).to.equal(false);
  });

  it("addJsonReporterForCi: fires on github when json is missing", function () {
    const h = findHint("addJsonReporterForCi");
    expect(
      h.when(
        fakeCtx({ config: { reporters: ["terminal"] }, isGitHubRepo: true })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({ config: { reporters: ["terminal", "json"] }, isGitHubRepo: true })
      )
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({ config: { reporters: ["terminal"] }, isGitHubRepo: false })
      )
    ).to.equal(false);
  });

  it("sponsorProject: fires once any tests ran", function () {
    const h = findHint("sponsorProject");
    expect(h.when(fakeCtx({ totalTests: 1, failedCount: 0 }))).to.equal(true);
    expect(h.when(fakeCtx({ totalTests: 1, failedCount: 1 }))).to.equal(false);
    expect(h.when(fakeCtx({ totalTests: 0 }))).to.equal(false);
  });

  it("setOutputDir: fires when output is missing or '.' and specs ran", function () {
    const h = findHint("setOutputDir");
    expect(h.when(fakeCtx({ config: {}, totalSpecs: 1 }))).to.equal(true);
    expect(h.when(fakeCtx({ config: { outputDir: "." }, totalSpecs: 1 }))).to.equal(true);
    expect(h.when(fakeCtx({ config: { outputDir: "out" }, totalSpecs: 1 }))).to.equal(false);
    expect(h.when(fakeCtx({ config: {}, totalSpecs: 0 }))).to.equal(false);
  });

  // ----- feature discovery (priority 40) -----

  it("useAnnotateStepForRecordings: fires for recorders who aren't annotating yet", function () {
    const h = findHint("useAnnotateStepForRecordings");
    expect(
      h.when(
        fakeCtx({ producedRecordings: true, usedStepTypes: new Set(["record"]) })
      )
    ).to.equal(true);
    // Already using annotate -> don't pitch the feature back at them.
    expect(
      h.when(
        fakeCtx({
          producedRecordings: true,
          usedStepTypes: new Set(["record", "annotate"]),
        })
      )
    ).to.equal(false);
    // No recordings -> the annotate step's main draw doesn't apply, and
    // useAnnotationsOnScreenshots covers the still-image case.
    expect(
      h.when(fakeCtx({ producedRecordings: false, usedStepTypes: new Set() }))
    ).to.equal(false);
  });

  it("useAnnotationsOnScreenshots: fires for screenshot users who aren't annotating yet", function () {
    const h = findHint("useAnnotationsOnScreenshots");
    expect(
      h.when(fakeCtx({ producedScreenshots: true, usedAnnotations: false }))
    ).to.equal(true);
    // Already annotating -> don't pitch the feature back at them.
    expect(
      h.when(fakeCtx({ producedScreenshots: true, usedAnnotations: true }))
    ).to.equal(false);
    // No screenshots at all -> useScreenshotStep is the relevant hint.
    expect(
      h.when(fakeCtx({ producedScreenshots: false, usedAnnotations: false }))
    ).to.equal(false);
  });

  it("useScreenshotStep: fires when 3+ tests use a browser but no screenshot was produced", function () {
    const h = findHint("useScreenshotStep");
    expect(
      h.when(
        fakeCtx({
          totalTests: 5,
          usedBrowserContexts: new Set(["chrome"]),
          producedScreenshots: false,
        })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          totalTests: 5,
          usedBrowserContexts: new Set(["chrome"]),
          producedScreenshots: true,
        })
      )
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({ totalTests: 5, usedBrowserContexts: new Set() })
      )
    ).to.equal(false);
  });

  it("useCheckLinkStep: fires when goTo is used but checkLink isn't", function () {
    const h = findHint("useCheckLinkStep");
    expect(h.when(fakeCtx({ usedStepTypes: new Set(["goTo"]) }))).to.equal(true);
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["goTo", "checkLink"]) }))
    ).to.equal(false);
  });

  it("useHttpRequestStep: fires when runShell is used with curl and no httpRequest", function () {
    const h = findHint("useHttpRequestStep");
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["runShell"]),
          hasCurlInRunShell: true,
        })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["runShell", "httpRequest"]),
          hasCurlInRunShell: true,
        })
      )
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["runShell"]),
          hasCurlInRunShell: false,
        })
      )
    ).to.equal(false);
  });

  it("useRunCodeStep: fires when runShell drives node/python and runCode isn't used", function () {
    const h = findHint("useRunCodeStep");
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["runShell"]),
          hasNodeOrPythonInRunShell: true,
        })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["runShell", "runCode"]),
          hasNodeOrPythonInRunShell: true,
        })
      )
    ).to.equal(false);
  });

  it("useAssertionsForOutputChecks: fires for an output step with no custom assertions", function () {
    const h = findHint("useAssertionsForOutputChecks");
    expect(h.priority).to.equal(40);
    // Positive: a runShell step, user isn't asserting on outputs yet.
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["runShell"]) }))
    ).to.equal(true);
    // Also fires for httpRequest / runCode.
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["httpRequest"]) }))
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["runCode"]) }))
    ).to.equal(true);
    // Negative: already using custom assertions -> skip.
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["runShell"]),
          usedCustomAssertions: true,
        })
      )
    ).to.equal(false);
    // Negative: no output-producing step in the run -> skip.
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["goTo", "find"]) }))
    ).to.equal(false);
  });

  it("useRetryForTransientErrors: fires when a request failed transiently and retry isn't used", function () {
    const h = findHint("useRetryForTransientErrors");
    expect(h.priority).to.equal(20);
    // Positive: a request FAILed with a transient status (429/5xx), no retry.
    expect(h.when(fakeCtx({ failedTransientRequest: true }))).to.equal(true);
    // Negative: already using retry -> skip.
    expect(
      h.when(fakeCtx({ failedTransientRequest: true, usedRetry: true }))
    ).to.equal(false);
    // Negative: no transient request failure (e.g. a 404, or a non-request
    // failure) -> skip.
    expect(h.when(fakeCtx({ failedTransientRequest: false }))).to.equal(false);
  });

  it("setRunShellShell: fires on a FAILed runShell without an explicit shell on Windows", function () {
    const h = findHint("setRunShellShell");
    expect(h.priority).to.equal(20);
    // Positive: a runShell step FAILed on Windows without choosing a shell —
    // likely a cmd-flavored command now running under the bash default.
    expect(
      h.when(
        fakeCtx({ platform: "win32", failedRunShellWithoutShell: true })
      )
    ).to.equal(true);
    // Negative: not Windows -> POSIX ran bash before and after; skip.
    expect(
      h.when(
        fakeCtx({ platform: "linux", failedRunShellWithoutShell: true })
      )
    ).to.equal(false);
    // Negative: no shell-less runShell failure -> skip.
    expect(h.when(fakeCtx({ platform: "win32" }))).to.equal(false);
    // Negative: a config-level non-bash shell ran the command — the hint's
    // "bash default" diagnosis would be wrong; skip.
    expect(
      h.when(
        fakeCtx({
          platform: "win32",
          failedRunShellWithoutShell: true,
          config: { shell: "cmd" },
        })
      )
    ).to.equal(false);
  });

  it("setAnnotationTimeout: fires when an annotation target went missing and asked for no extra time", function () {
    const h = findHint("setAnnotationTimeout");
    expect(h.priority).to.equal(20);
    // Positive: a target never resolved and nothing asked to wait longer.
    expect(
      h.when(fakeCtx({ failedAnnotationTargetWithoutTimeout: true }))
    ).to.equal(true);
    // Negative: no such failure -> skip.
    expect(
      h.when(fakeCtx({ failedAnnotationTargetWithoutTimeout: false }))
    ).to.equal(false);
    // The payload has to name the field and show where it goes, or it isn't
    // actionable.
    expect(h.markdown).to.contain("timeout");
    expect(h.markdown).to.contain("annotate");
  });

  it("useRunBrowserScriptStep: fires on browser + find when runBrowserScript isn't used", function () {
    const h = findHint("useRunBrowserScriptStep");
    // Positive: browser test that inspects the DOM via find, no runBrowserScript yet.
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(["chrome"]),
          usedStepTypes: new Set(["goTo", "find"]),
        })
      )
    ).to.equal(true);
    // Already using runBrowserScript -> skip.
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(["chrome"]),
          usedStepTypes: new Set(["goTo", "find", "runBrowserScript"]),
        })
      )
    ).to.equal(false);
    // No browser context -> skip.
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["find"]) }))
    ).to.equal(false);
  });

  it("useLoadCookieSaveCookie: fires only on browser + loadVariables + type + click and no loadCookie", function () {
    const h = findHint("useLoadCookieSaveCookie");
    // Positive case: every required step type plus a browser.
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(["chrome"]),
          usedStepTypes: new Set(["loadVariables", "type", "click"]),
        })
      )
    ).to.equal(true);
    // Already using loadCookie -> skip.
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(["chrome"]),
          usedStepTypes: new Set(["loadVariables", "type", "click", "loadCookie"]),
        })
      )
    ).to.equal(false);
    // Already using loadState -> skip.
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(["chrome"]),
          usedStepTypes: new Set(["loadVariables", "type", "click", "loadState"]),
        })
      )
    ).to.equal(false);
    // It suggests the whole login, in a step that validates.
    expect(h.markdown).to.include('{ "saveState": "auth.json" }');
    expect(h.markdown).to.include('{ "loadState": "auth.json" }');
    // No browser -> skip (not a login-driven flow).
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(),
          usedStepTypes: new Set(["loadVariables", "type", "click"]),
        })
      )
    ).to.equal(false);
    // Missing loadVariables -> skip (the user's revised predicate
    // requires loadVariables as a stronger signal of an env-driven
    // login flow).
    expect(
      h.when(
        fakeCtx({
          usedBrowserContexts: new Set(["chrome"]),
          usedStepTypes: new Set(["type", "click"]),
        })
      )
    ).to.equal(false);
  });

  it("useOpenApiValidation: fires on httpRequest usage without openApi integration", function () {
    const h = findHint("useOpenApiValidation");
    expect(
      h.when(fakeCtx({ usedStepTypes: new Set(["httpRequest"]), config: {} }))
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["httpRequest"]),
          config: { integrations: { openApi: [{ name: "x" }] } },
        })
      )
    ).to.equal(false);
  });

  // ----- advanced / setup (priority 50) -----

  it("useSpecFilterForIteration: fires when 30+ specs and no filter active", function () {
    const h = findHint("useSpecFilterForIteration");
    expect(h.when(fakeCtx({ totalSpecs: 30 }))).to.equal(true);
    expect(h.when(fakeCtx({ totalSpecs: 30, config: { specFilter: ["x"] } }))).to.equal(false);
    expect(h.when(fakeCtx({ totalSpecs: 30, config: { testFilter: ["x"] } }))).to.equal(false);
    expect(h.when(fakeCtx({ totalSpecs: 5 }))).to.equal(false);
    // Empty arrays are not active filters — must not silence the hint.
    expect(
      h.when(fakeCtx({ totalSpecs: 30, config: { specFilter: [], testFilter: [] } }))
    ).to.equal(true);
  });

  it("setInputScope: fires only when recursive (default) and 100+ specs", function () {
    const h = findHint("setInputScope");
    expect(h.when(fakeCtx({ totalSpecs: 101 }))).to.equal(true);
    expect(h.when(fakeCtx({ totalSpecs: 101, config: { recursive: false } }))).to.equal(false);
    expect(h.when(fakeCtx({ totalSpecs: 50 }))).to.equal(false);
  });

  it("setConcurrentRunners: fires for many-context serial runs without recordings", function () {
    const h = findHint("setConcurrentRunners");
    expect(h.priority).to.equal(50);
    expect(h.when(fakeCtx({ totalContexts: 5 }))).to.equal(true);
    // Too few contexts to benefit from parallelism.
    expect(h.when(fakeCtx({ totalContexts: 4 }))).to.equal(false);
    // Already concurrent — numeric or `true` (CPU-count mode).
    expect(
      h.when(fakeCtx({ totalContexts: 5, config: { concurrentRunners: 2 } }))
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({ totalContexts: 5, config: { concurrentRunners: true } })
      )
    ).to.equal(false);
    // Explicit sequential default still fires.
    expect(
      h.when(fakeCtx({ totalContexts: 5, config: { concurrentRunners: 1 } }))
    ).to.equal(true);
    // This run had no recordings, so the hint doesn't second-guess a run
    // that already records (the recordConcurrently hint covers that case).
    expect(
      h.when(fakeCtx({ totalContexts: 5, producedRecordings: true }))
    ).to.equal(false);
    // The body must not tell users to pin concurrentRunners to 1 for
    // recording: the browser engine is concurrency-safe and ffmpeg
    // recordings are auto-serialized by the scheduler (#343/#380).
    expect(h.markdown).to.not.match(/record video/i);
    // The still-valid shared-variables guidance stays.
    expect(h.markdown).to.match(/share variables/i);
  });

  it("recordConcurrently: fires only when the run serialized recordings", function () {
    const h = findHint("recordConcurrently");
    expect(h.priority).to.equal(50);
    expect(h.when(fakeCtx({ recordingSerialized: true }))).to.equal(true);
    expect(h.when(fakeCtx({ recordingSerialized: false }))).to.equal(false);
  });

  it("refreshStaleRecording: fires only when a phantom span flagged a stale recording", function () {
    const h = findHint("refreshStaleRecording");
    expect(h.priority).to.equal(20);
    expect(h.when(fakeCtx({ hasStaleRecordings: true }))).to.equal(true);
    expect(h.when(fakeCtx({ hasStaleRecordings: false }))).to.equal(false);
    // The body must point at the fix: a headed re-run.
    expect(h.markdown).to.match(/headed/i);
  });

  it("extractBeforeAllSharedSetup: fires on ≥5 specs without beforeAll regardless of step types", function () {
    const h = findHint("extractBeforeAllSharedSetup");
    expect(h.markdown).to.include('{ "beforeAll": "./setup.spec.json" }');
    // Predicate is `totalSpecs >= 5 && !config.beforeAll` — the
    // earlier `usedStepTypes.has("loadVariables")` gate was dropped in
    // a manual edit because the setup-extraction advice applies
    // broadly, not just to env-driven suites.
    expect(
      h.when(
        fakeCtx({ totalSpecs: 6, usedStepTypes: new Set(["loadVariables"]) })
      )
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ totalSpecs: 6, usedStepTypes: new Set() }))
    ).to.equal(true);
    // Already has beforeAll => skip.
    expect(
      h.when(
        fakeCtx({
          totalSpecs: 6,
          usedStepTypes: new Set(["loadVariables"]),
          config: { beforeAll: "./setup.spec.json" },
        })
      )
    ).to.equal(false);
    // Under the spec-count threshold => skip.
    expect(
      h.when(fakeCtx({ totalSpecs: 4, usedStepTypes: new Set() }))
    ).to.equal(false);
  });

  it("extractAfterAllCleanup: fires on ≥5 specs without afterAll regardless of step types", function () {
    const h = findHint("extractAfterAllCleanup");
    // The current predicate is `totalSpecs >= 5 && !config.afterAll`
    // — the earlier `usedStepTypes.has("saveCookie")` gate was
    // dropped in a manual edit because the cleanup advice applies
    // broadly, not just to cookie-saving suites.
    expect(
      h.when(
        fakeCtx({ totalSpecs: 6, usedStepTypes: new Set(["saveCookie"]) })
      )
    ).to.equal(true);
    expect(
      h.when(fakeCtx({ totalSpecs: 6, usedStepTypes: new Set() }))
    ).to.equal(true);
    // Already has afterAll => skip.
    expect(
      h.when(
        fakeCtx({
          totalSpecs: 6,
          usedStepTypes: new Set(["saveCookie"]),
          config: { afterAll: "./cleanup.spec.json" },
        })
      )
    ).to.equal(false);
    // Under the spec-count threshold => skip.
    expect(
      h.when(fakeCtx({ totalSpecs: 4, usedStepTypes: new Set() }))
    ).to.equal(false);
  });

  it("setOriginForRelativeUrls: fires on goTo + relative URL with no origin set", function () {
    const h = findHint("setOriginForRelativeUrls");
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["goTo"]),
          hasRelativeUrls: true,
        })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["goTo"]),
          hasRelativeUrls: true,
          config: { origin: "https://x" },
        })
      )
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({
          usedStepTypes: new Set(["goTo"]),
          hasRelativeUrls: false,
        })
      )
    ).to.equal(false);
  });

  it("enableTelemetryUserIdForTeam: fires for github repos with telemetry on but userId missing", function () {
    const h = findHint("enableTelemetryUserIdForTeam");
    expect(
      h.when(
        fakeCtx({
          isGitHubRepo: true,
          config: { telemetry: { send: true } },
        })
      )
    ).to.equal(true);
    expect(
      h.when(
        fakeCtx({
          isGitHubRepo: true,
          config: { telemetry: { send: true, userId: "team" } },
        })
      )
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({
          isGitHubRepo: false,
          config: { telemetry: { send: true } },
        })
      )
    ).to.equal(false);
    expect(
      h.when(
        fakeCtx({
          isGitHubRepo: true,
          config: { telemetry: { send: false } },
        })
      )
    ).to.equal(false);
  });
});

describe("hints CLI wiring", function () {
  // Spawn the real CLI in --help mode. This proves three things in one
  // shot, none of which the unit tests can prove on their own:
  //   1. `import { maybeShowHint } from "./hints/index.js"` in src/cli.ts
  //      resolves through the compiled dist/ tree (no broken type or
  //      ESM-extension issue).
  //   2. The --hints / --no-hints flag is actually registered on the
  //      command tree used by the bin entry point (not just on a stale
  //      copy in dist/).
  //   3. the parser accepts --no-hints without erroring out.
  //
  // We don't run an actual test spec — that would slow this suite down a
  // lot for a marginal extra signal. The maybeShowHint logic is fully
  // exercised by the unit tests above.
  this.timeout(20000);

  it("--help advertises the --no-hints flag", function () {
    const r = spawnSync(process.execPath, [CLI, "--help"], {
      encoding: "utf8",
    });
    expect(r.status, `stderr: ${r.stderr}`).to.equal(0);
    expect(r.stdout).to.include("--no-hints");
  });

  it("accepts --no-hints without erroring (parses through to runTests)", function () {
    // We just want to confirm the parser accepts the flag. Pass --version too so
    // we exit before doing any actual work.
    const r = spawnSync(process.execPath, [CLI, "--no-hints", "--version"], {
      encoding: "utf8",
    });
    expect(r.status, `stderr: ${r.stderr}`).to.equal(0);
    expect(r.stdout.trim()).to.match(/^\d+\.\d+\.\d+/);
  });
});

// ---------------------------------------------------------------------
// omitSurfaceForActiveApp (ADR 01081): repeated explicit app-surface
// references are redundant once the app is the active surface.
// ---------------------------------------------------------------------

describe("walkResults repeated app-surface references", function () {
  function specWithSteps(steps) {
    return { specs: [{ tests: [{ contexts: [{ steps }] }] }] };
  }

  it("flags three or more surface-sensitive steps naming the same app", function () {
    const data = walkResults(
      specWithSteps([
        { startSurface: { app: "notepad" } },
        { find: { elementText: "File", surface: { app: "notepad" } } },
        { click: { elementText: "Save", surface: { app: "notepad" } } },
        { screenshot: { path: "s.png", surface: { app: "notepad" } } },
      ])
    );
    expect(data.repeatedAppSurfaceRefs).to.equal(true);
  });

  it("does not flag fewer than three references to one app", function () {
    const data = walkResults(
      specWithSteps([
        { find: { elementText: "File", surface: { app: "notepad" } } },
        { click: { elementText: "Save", surface: { app: "notepad" } } },
      ])
    );
    expect(data.repeatedAppSurfaceRefs).to.equal(false);
  });

  it("does not flag references spread across different apps", function () {
    const data = walkResults(
      specWithSteps([
        { find: { elementText: "a", surface: { app: "one" } } },
        { find: { elementText: "b", surface: { app: "two" } } },
        { find: { elementText: "c", surface: { app: "three" } } },
      ])
    );
    expect(data.repeatedAppSurfaceRefs).to.equal(false);
  });

  it("counts only surface-sensitive steps (closeSurface refs don't count)", function () {
    const data = walkResults(
      specWithSteps([
        { closeSurface: { app: "notepad" } },
        { closeSurface: { app: "notepad" } },
        { closeSurface: { app: "notepad" } },
      ])
    );
    expect(data.repeatedAppSurfaceRefs).to.equal(false);
  });

  it("keeps the hint-side key list in sync with the runtime's surface-sensitive list", function () {
    expect([...SURFACE_SENSITIVE_HINT_KEYS].sort()).to.deep.equal(
      [...SURFACE_SENSITIVE_STEP_KEYS].sort()
    );
  });
});

describe("omitSurfaceForActiveApp hint", function () {
  it("is registered at priority 50", function () {
    const hint = findHint("omitSurfaceForActiveApp");
    expect(hint).to.not.equal(undefined);
    expect(hint.priority).to.equal(50);
  });

  it("fires when a run repeatedly targeted one app explicitly", function () {
    const hint = findHint("omitSurfaceForActiveApp");
    expect(hint.when(fakeCtx({ repeatedAppSurfaceRefs: true }))).to.equal(true);
  });

  it("stays quiet without the repeated-reference signal", function () {
    const hint = findHint("omitSurfaceForActiveApp");
    expect(hint.when(fakeCtx({ repeatedAppSurfaceRefs: false }))).to.equal(false);
  });
});

// ADR 01178: a masked variable whose name doesn't look secret may not be one.
describe("listPublicVariables hint", function () {
  afterEach(() => resetMasking());

  it("is registered at priority 30", function () {
    expect(findHint("listPublicVariables").priority).to.equal(30);
  });

  it("fires when a masked name doesn't look secret", function () {
    const hint = findHint("listPublicVariables");
    expect(hint.when(fakeCtx({ maskedNonSecretNames: new Set(["BASE_URL"]) }))).to.equal(true);
    expect(hint.when(fakeCtx({ maskedNonSecretNames: new Set() }))).to.equal(false);
  });

  it("names each variable and the line to add", function () {
    const md = findHint("listPublicVariables").markdown(
      fakeCtx({ maskedNonSecretNames: new Set(["BASE_URL", "APP_ENV"]) })
    );
    expect(md).to.include(
      "`BASE_URL` and `APP_ENV` show as `***NAME***` in this run's output. If they aren't secret, list them in `publicVariables`:"
    );
    expect(md).to.include('"publicVariables": ["BASE_URL", "APP_ENV"]');
    const one = findHint("listPublicVariables").markdown(fakeCtx({ maskedNonSecretNames: new Set(["BASE_URL"]) }));
    expect(one).to.include("`BASE_URL` shows as `***NAME***` in this run's output. If it isn't secret, list it in `publicVariables`:");
  });

  it("collects masked names from the run, leaving out secret-looking ones", async function () {
    registerEnvValues({ BASE_URL: "https://api.example.com", API_TOKEN: "tok-12345", UNUSED_VAR: "never-shown" });
    maskString("https://api.example.com tok-12345");
    const root = makeTmpDir();
    try {
      const ctx = await buildHintContext({ cwd: root, isTTY: true, adapters: [] });
      expect([...ctx.maskedNonSecretNames]).to.deep.equal(["BASE_URL"]);
    } finally {
      rmTmpDir(root);
    }
  });
});

// ADR 01311: words a recording's voice had to guess, from stopRecord outputs.
describe("addPronunciations hint", function () {
  it("is registered at priority 30", function () {
    expect(findHint("addPronunciations").priority).to.equal(30);
  });

  it("fires only when a voice guessed a word", function () {
    const hint = findHint("addPronunciations");
    expect(hint.when(fakeCtx({ guessedNarrationWords: new Set(["kubectl"]) }))).to.equal(true);
    expect(hint.when(fakeCtx({ guessedNarrationWords: new Set() }))).to.equal(false);
  });

  it("names the words and shows the entries to add", function () {
    const md = findHint("addPronunciations").markdown(fakeCtx({ guessedNarrationWords: new Set(["kubectl", "Grafana"]) }));
    expect(md).to.include("`kubectl` and `Grafana`");
    expect(md).to.include("voiceover.pronunciations");
    expect(md).to.include('"kubectl": "');
  });

  it("collects guessed words from stopRecord outputs across the run", function () {
    const data = walkResults({
      specs: [
        {
          tests: [
            {
              contexts: [
                {
                  steps: [
                    { stopRecord: true, outputs: { guessedWords: ["kubectl", "Grafana"] } },
                    { stopRecord: true, outputs: { guessedWords: ["kubectl"] } },
                    { stopRecord: true, outputs: {} },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect([...data.guessedNarrationWords]).to.deep.equal(["kubectl", "Grafana"]);
    expect(walkResults({ specs: [] }).guessedNarrationWords.size).to.equal(0);
  });
});
