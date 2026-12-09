#!/usr/bin/env node
// Refresh the pinned runCode toolchains in src/runtime/toolchainPins.json
// (ADR 01260). Zero dependencies.
//
// Usage:
//   node scripts/pin-toolchain.cjs --check [--json] list pins with a newer release in their line
//   node scripts/pin-toolchain.cjs <tool> [version] pin one tool (newest in its line by default)
//   node scripts/pin-toolchain.cjs                  refresh every tool
//
// Every platform's asset is downloaded into .tmp/pins/, hashed, checked
// against the vendor's checksum where one is published, and recorded with
// its sha256 and size. Set GITHUB_TOKEN (or GH_TOKEN) to avoid GitHub's
// anonymous rate limit.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const ROOT = path.join(__dirname, "..");
const PINS_PATH = path.join(ROOT, "src", "runtime", "toolchainPins.json");
const DOWNLOAD_DIR = path.join(ROOT, ".tmp", "pins");
const PLATFORMS = ["win32-x64", "darwin-arm64", "linux-x64", "linux-arm64"];

// The release line each pin follows. `null` means any release.
const LINES = {
  python: "3.13",
  php: "8.5",
  go: "1",
  java: "21",
  kotlin: "2",
  dotnet: "10",
  powershell: "7",
  ruby: "4",
  zig: "0.17",
  rust: "1",
  mise: null,
};

// --- Pure helpers (unit-tested) ---------------------------------------------

function compareVersions(a, b) {
  // `-N` is a rebuild, as in Ruby's `4.0.10-2`.
  const pa = String(a).split(/[.+-]/).map(Number);
  const pb = String(b).split(/[.+-]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

const inLine = (version, line) => !line || version === line || version.startsWith(`${line}.`);

function newestInLine(versions, line) {
  return versions.filter((v) => inLine(v, line)).sort(compareVersions).at(-1);
}

function need(value, what) {
  if (!value) throw new Error(`Couldn't find ${what}.`);
  return value;
}

// One asset from a GitHub release, keeping its published digest.
function ghAsset(release, name) {
  const asset = need(release.assets.find((a) => a.name === name), `\`${name}\` in release \`${release.tag_name}\``);
  const out = { url: asset.browser_download_url };
  if (asset.digest?.startsWith("sha256:")) out.sha256 = asset.digest.slice(7);
  return out;
}

function pickGo(list, line, version) {
  const v = version ?? newestInLine(list.filter((r) => r.stable).map((r) => r.version.replace(/^go/, "")), line);
  const release = need(list.find((r) => r.version === `go${v}`), `Go ${v}`);
  const want = { "win32-x64": ["windows", "amd64"], "darwin-arm64": ["darwin", "arm64"], "linux-x64": ["linux", "amd64"], "linux-arm64": ["linux", "arm64"] };
  const platforms = {};
  for (const [key, [os, arch]] of Object.entries(want)) {
    const file = need(release.files.find((f) => f.kind === "archive" && f.os === os && f.arch === arch), `Go ${v} for ${key}`);
    platforms[key] = [{ url: `https://go.dev/dl/${file.filename}`, sha256: file.sha256 }];
  }
  return { version: v, platforms };
}

// Tags like `v2.5.0`, `4.0.10`, or a rebuild `4.0.10-2`. Anything else
// (RCs, previews) isn't a stable release.
function parseTag(tag) {
  const m = /^v?(\d+(?:\.\d+)*)(?:-(\d+))?$/.exec(tag);
  return m ? { version: m[1], build: Number(m[2] ?? 0) } : null;
}

function pickGithubRelease(releases, line, version) {
  const candidates = releases
    .filter((r) => !r.prerelease && !r.draft)
    .map((release) => ({ release, ...parseTag(release.tag_name) }))
    .filter((c) => c.version && (version ? [c.version, `${c.version}-${c.build}`].includes(version) : inLine(c.version, line)))
    .sort((a, b) => compareVersions(a.version, b.version) || a.build - b.build);
  const best = need(candidates.at(-1), `a release for ${version ?? `line ${line}`}`);
  // A rebuild keeps its suffix, so `--check` sees it and its cache copy is new.
  return { version: best.build ? `${best.version}-${best.build}` : best.version, base: best.version, release: best.release };
}

const PYTHON_TRIPLES = {
  "win32-x64": "x86_64-pc-windows-msvc",
  "darwin-arm64": "aarch64-apple-darwin",
  "linux-x64": "x86_64-unknown-linux-gnu",
  "linux-arm64": "aarch64-unknown-linux-gnu",
};

// The newest python-build-standalone release that has the line for every
// platform. `version` is `3.13.18` or `3.13.18+20261201`.
function pickPython(releases, line, version) {
  const [wantVersion] = (version ?? "").split("+");
  for (const release of releases) {
    const found = {};
    for (const asset of release.assets) {
      const m = /^cpython-(\d+\.\d+\.\d+)\+\d+-(.+)-install_only\.tar\.gz$/.exec(asset.name);
      if (!m || !(wantVersion ? m[1] === wantVersion : inLine(m[1], line))) continue;
      (found[m[1]] ??= {})[m[2]] = asset.name;
    }
    const v = newestInLine(Object.keys(found).filter((ver) => PLATFORMS.every((p) => found[ver][PYTHON_TRIPLES[p]])), null);
    if (!v) continue;
    const platforms = {};
    for (const p of PLATFORMS) platforms[p] = [ghAsset(release, found[v][PYTHON_TRIPLES[p]])];
    return { version: v, platforms };
  }
  throw new Error(`Couldn't find Python ${version ?? line} for every platform.`);
}

function pickPhp(common, windows, line, version) {
  const names = {
    "win32-x64": (v) => [windows, `php-${v}-cli-win.zip`],
    "darwin-arm64": (v) => [common, `php-${v}-cli-macos-aarch64.tar.gz`],
    "linux-x64": (v) => [common, `php-${v}-cli-linux-x86_64.tar.gz`],
    "linux-arm64": (v) => [common, `php-${v}-cli-linux-aarch64.tar.gz`],
  };
  const find = (list, name) => list.find((e) => !e.is_dir && e.name === name);
  const versions = [...new Set(common.map((e) => /^php-(\d+\.\d+\.\d+)-cli-/.exec(e.name)?.[1]).filter(Boolean))];
  const complete = versions.filter((v) => Object.values(names).every((n) => find(...n(v))));
  const v = need(version ?? newestInLine(complete, line), `PHP ${line} for every platform`);
  const platforms = {};
  for (const [key, n] of Object.entries(names)) {
    const entry = need(find(...n(v)), `PHP ${v} for ${key}`);
    platforms[key] = [{ url: `https://dl.static-php.dev${entry.full_path}` }];
  }
  return { version: v, platforms };
}

// Entries are `{ release_name, binary }`, as Adoptium's latest-assets API
// returns them.
function pickTemurin(entries) {
  const want = { "win32-x64": ["windows", "x64"], "darwin-arm64": ["mac", "aarch64"], "linux-x64": ["linux", "x64"], "linux-arm64": ["linux", "aarch64"] };
  const platforms = {};
  const names = new Set();
  for (const [key, [os, arch]] of Object.entries(want)) {
    const entry = need(
      entries.find((e) => e.binary.os === os && e.binary.architecture === arch && e.binary.image_type === "jdk" && e.binary.jvm_impl === "hotspot"),
      `a Temurin JDK for ${key}`
    );
    names.add(entry.release_name);
    platforms[key] = [{ url: entry.binary.package.link, sha256: entry.binary.package.checksum }];
  }
  if (names.size > 1) throw new Error(`Couldn't pin Temurin: platforms are on different releases (${[...names].join(", ")}).`);
  return { version: [...names][0].replace(/^jdk-/, ""), platforms };
}

function pickDotnet(json, version) {
  const v = version ?? json["latest-sdk"];
  const sdk = need(json.releases.flatMap((r) => r.sdks ?? [r.sdk]).find((s) => s?.version === v), `.NET SDK ${v}`);
  const want = { "win32-x64": ["win-x64", ".zip"], "darwin-arm64": ["osx-arm64", ".tar.gz"], "linux-x64": ["linux-x64", ".tar.gz"], "linux-arm64": ["linux-arm64", ".tar.gz"] };
  const platforms = {};
  for (const [key, [rid, ext]] of Object.entries(want)) {
    const file = need(sdk.files.find((f) => f.rid === rid && f.name.endsWith(ext)), `.NET SDK ${v} for ${key}`);
    platforms[key] = [{ url: file.url, sha512: file.hash }];
  }
  return { version: v, platforms };
}

function pickZig(json, line, version) {
  const v = version ?? newestInLine(Object.keys(json.releases).filter((r) => /^\d+\.\d+\.\d+$/.test(r)), line);
  const files = need(json.releases[v], `ziglang ${v}`);
  const want = {
    "win32-x64": /-win_amd64\.whl$/,
    "darwin-arm64": /-macosx_\d+_\d+_arm64\.whl$/,
    "linux-x64": /-manylinux_[^-]*x86_64[^-]*\.whl$/,
    "linux-arm64": /-manylinux_[^-]*aarch64[^-]*\.whl$/,
  };
  const platforms = {};
  for (const [key, re] of Object.entries(want)) {
    const file = need(files.find((f) => re.test(f.filename)), `ziglang ${v} for ${key}`);
    platforms[key] = [{ url: file.url, sha256: file.digests.sha256 }];
  }
  return { version: v, platforms };
}

// Just enough TOML for channel-rust-*.toml: `[pkg.<name>.target.<triple>]`
// sections with `url` and `hash`, plus `[pkg.rustc]`'s version.
function parseRustManifest(toml) {
  const pkgs = {};
  let version;
  let section = null;
  for (const raw of toml.split(/\r?\n/)) {
    const line = raw.trim();
    const header = /^\[pkg\.([^.\]]+)(?:\.target\.([^\]]+))?\]$/.exec(line);
    if (header) {
      section = header[2] ? ((pkgs[header[1]] ??= {})[header[2]] = {}) : header[1] === "rustc" ? "rustc" : null;
      continue;
    }
    if (line.startsWith("[")) {
      section = null;
      continue;
    }
    const kv = /^(\w+) = "(.*)"$/.exec(line);
    if (!kv || !section) continue;
    if (section === "rustc" && kv[1] === "version") version = kv[2].split(" ")[0];
    else if (typeof section === "object" && (kv[1] === "url" || kv[1] === "hash")) section[kv[1]] = kv[2];
  }
  return { version, pkgs };
}

// Windows uses the GNU target with rust-mingw, so it links without Visual
// Studio. Linux builds for musl and links with rust-lld. macOS uses the
// system `cc`.
const RUST_COMPONENTS = {
  "win32-x64": [["rustc", "x86_64-pc-windows-gnu"], ["rust-std", "x86_64-pc-windows-gnu"], ["rust-mingw", "x86_64-pc-windows-gnu"]],
  "darwin-arm64": [["rustc", "aarch64-apple-darwin"], ["rust-std", "aarch64-apple-darwin"]],
  "linux-x64": [["rustc", "x86_64-unknown-linux-gnu"], ["rust-std", "x86_64-unknown-linux-musl"]],
  "linux-arm64": [["rustc", "aarch64-unknown-linux-gnu"], ["rust-std", "aarch64-unknown-linux-musl"]],
};

function rustAssets(manifest) {
  const platforms = {};
  for (const [key, parts] of Object.entries(RUST_COMPONENTS)) {
    platforms[key] = parts.map(([pkg, target]) => {
      const entry = need(manifest.pkgs[pkg]?.[target]?.url && manifest.pkgs[pkg][target], `Rust \`${pkg}\` for ${target}`);
      return { url: entry.url, sha256: entry.hash };
    });
  }
  return { version: manifest.version, platforms };
}

function checkPins(pins, newest) {
  return Object.keys(pins)
    .filter((tool) => newest[tool] && compareVersions(newest[tool], pins[tool].version) > 0)
    .map((tool) => ({ tool, pinned: pins[tool].version, newest: newest[tool] }));
}

// `--check` output: a line per stale pin, or with `--json` an array of
// `{ tool, pinned, newest }` for the toolchain-pins workflow.
function formatCheck(stale, json) {
  if (json) return JSON.stringify(stale);
  if (stale.length === 0) return "Every pin is current.";
  return stale.map((s) => `${s.tool}: ${s.pinned} -> ${s.newest}`).join("\n");
}

// --- Network ------------------------------------------------------------------

/* c8 ignore start — network and disk; the pickers above carry the logic. */
async function getJson(url) {
  const headers = { "user-agent": "doc-detective-pin-toolchain" };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token && url.startsWith("https://api.github.com/")) headers.authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Couldn't fetch \`${url}\`: HTTP ${res.status}.`);
  return url.endsWith(".toml") ? res.text() : res.json();
}

const github = (repo, rest) => getJson(`https://api.github.com/repos/${repo}/${rest}`);

async function githubPick(repo, tool, version, names) {
  const releases = await github(repo, "releases?per_page=100");
  const { version: v, base, release } = pickGithubRelease(releases, LINES[tool], version);
  const platforms = {};
  for (const [key, name] of Object.entries(names(base))) platforms[key] = [ghAsset(release, name)];
  return { version: v, platforms };
}

const RESOLVERS = {
  async python(version) {
    const tag = version?.split("+")[1];
    const releases = tag
      ? [await github("astral-sh/python-build-standalone", `releases/tags/${tag}`)]
      : await github("astral-sh/python-build-standalone", "releases?per_page=5");
    return pickPython(releases, LINES.python, version);
  },
  async php(version) {
    const base = "https://dl.static-php.dev/static-php-cli";
    return pickPhp(await getJson(`${base}/common/?format=json`), await getJson(`${base}/windows/spc-max/?format=json`), LINES.php, version);
  },
  async go(version) {
    return pickGo(await getJson("https://go.dev/dl/?mode=json&include=all"), LINES.go, version);
  },
  async java(version) {
    if (!version) return pickTemurin(await getJson(`https://api.adoptium.net/v3/assets/latest/${LINES.java}/hotspot?image_type=jdk&vendor=eclipse`));
    const release = await getJson(`https://api.adoptium.net/v3/assets/release_name/eclipse/jdk-${encodeURIComponent(version)}?image_type=jdk&jvm_impl=hotspot`);
    return pickTemurin(release.binaries.map((binary) => ({ binary, release_name: release.release_name })));
  },
  kotlin: (version) =>
    githubPick("JetBrains/kotlin", "kotlin", version, (v) => Object.fromEntries(PLATFORMS.map((p) => [p, `kotlin-compiler-${v}.zip`]))),
  async dotnet(version) {
    return pickDotnet(await getJson(`https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/${LINES.dotnet}.0/releases.json`), version);
  },
  powershell: (version) =>
    githubPick("PowerShell/PowerShell", "powershell", version, (v) => ({
      "darwin-arm64": `powershell-${v}-osx-arm64.tar.gz`,
      "linux-x64": `powershell-${v}-linux-x64.tar.gz`,
      "linux-arm64": `powershell-${v}-linux-arm64.tar.gz`,
    })),
  ruby: (version) =>
    githubPick("jdx/ruby", "ruby", version, (v) => ({
      "darwin-arm64": `ruby-${v}.macos.tar.gz`,
      "linux-x64": `ruby-${v}.x86_64_linux.tar.gz`,
      "linux-arm64": `ruby-${v}.arm64_linux.tar.gz`,
    })),
  async zig(version) {
    return pickZig(await getJson("https://pypi.org/pypi/ziglang/json"), LINES.zig, version);
  },
  async rust(version) {
    const picked = rustAssets(parseRustManifest(await getJson(`https://static.rust-lang.org/dist/channel-rust-${version ?? "stable"}.toml`)));
    // A new major line is a decision for a person, not the weekly workflow.
    if (!version && !inLine(picked.version, LINES.rust)) throw new Error(`Couldn't pin rust: stable is ${picked.version}, outside line ${LINES.rust}.`);
    return picked;
  },
  mise: (version) =>
    githubPick("jdx/mise", "mise", version, (v) => ({
      "win32-x64": `mise-v${v}-windows-x64.zip`,
      "darwin-arm64": `mise-v${v}-macos-arm64.tar.gz`,
      // Intel Macs have no other pins, so mise is how they get toolchains.
      "darwin-x64": `mise-v${v}-macos-x64.tar.gz`,
      "linux-x64": `mise-v${v}-linux-x64.tar.gz`,
      "linux-arm64": `mise-v${v}-linux-arm64.tar.gz`,
    })),
};

async function hashFile(file) {
  const sha256 = crypto.createHash("sha256");
  const sha512 = crypto.createHash("sha512");
  await pipeline(fs.createReadStream(file), async function* (source) {
    for await (const chunk of source) {
      sha256.update(chunk);
      sha512.update(chunk);
    }
  });
  return { sha256: sha256.digest("hex"), sha512: sha512.digest("hex"), size: fs.statSync(file).size };
}

const matchesVendor = (asset, h) => (!asset.sha256 || asset.sha256 === h.sha256) && (!asset.sha512 || asset.sha512 === h.sha512);

// Download (or reuse a vendor-verified earlier download), hash, and check the
// vendor's checksum. Returns the pin entry.
async function pinAsset(tool, version, asset) {
  const dir = path.join(DOWNLOAD_DIR, tool, version);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, decodeURIComponent(new URL(asset.url).pathname.split("/").pop()));
  const hasVendorSum = Boolean(asset.sha256 || asset.sha512);
  if (!(hasVendorSum && fs.existsSync(file) && matchesVendor(asset, await hashFile(file)))) {
    const res = await fetch(asset.url, { headers: { "user-agent": "doc-detective-pin-toolchain" } });
    if (!res.ok) throw new Error(`Couldn't download \`${asset.url}\`: HTTP ${res.status}.`);
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
  }
  const h = await hashFile(file);
  if (!matchesVendor(asset, h)) {
    fs.rmSync(file, { force: true });
    throw new Error(`Couldn't pin ${tool} ${version}: \`${asset.url}\` doesn't match the vendor's checksum.`);
  }
  return { url: asset.url, sha256: h.sha256, size: h.size };
}

function readPins() {
  try {
    return JSON.parse(fs.readFileSync(PINS_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writePins(pins) {
  const ordered = {};
  for (const tool of Object.keys(LINES)) if (pins[tool]) ordered[tool] = pins[tool];
  fs.writeFileSync(PINS_PATH, `${JSON.stringify(ordered, null, 2)}\n`);
}

async function pinTool(tool, version) {
  const picked = await RESOLVERS[tool](version);
  const platforms = {};
  // Every platform the resolver names: PLATFORMS, plus darwin-x64 for mise.
  for (const key of Object.keys(picked.platforms)) {
    platforms[key] = await Promise.all(picked.platforms[key].map((asset) => pinAsset(tool, picked.version, asset)));
  }
  const pins = readPins();
  pins[tool] = { version: picked.version, platforms };
  writePins(pins);
  const mb = Object.entries(platforms).map(([k, a]) => `${k} ${Math.round(a.reduce((s, x) => s + x.size, 0) / 1048576)} MB`);
  console.log(`Pinned ${tool} ${picked.version}: ${mb.join(", ")}.`);
}

async function main(argv) {
  if (argv[0] === "--check") {
    const pins = readPins();
    const newest = {};
    for (const tool of Object.keys(pins)) {
      if (RESOLVERS[tool]) newest[tool] = (await RESOLVERS[tool]()).version;
    }
    console.log(formatCheck(checkPins(pins, newest), argv.includes("--json")));
    return;
  }
  const [tool, version] = argv;
  if (tool && !RESOLVERS[tool]) {
    console.error(`Couldn't pin \`${tool}\`. Use one of: ${Object.keys(RESOLVERS).join(", ")}.`);
    process.exitCode = 2;
    return;
  }
  for (const t of tool ? [tool] : Object.keys(RESOLVERS)) await pinTool(t, t === tool ? version : undefined);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
/* c8 ignore stop */

module.exports = {
  LINES,
  PLATFORMS,
  compareVersions,
  newestInLine,
  pickGo,
  pickGithubRelease,
  pickPython,
  pickPhp,
  pickTemurin,
  pickDotnet,
  pickZig,
  parseRustManifest,
  rustAssets,
  checkPins,
  formatCheck,
};
