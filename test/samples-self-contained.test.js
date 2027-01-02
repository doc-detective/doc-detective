// The samples run with no external service: every URL they name is a page or
// route of the sample site in samples/site, which samples/.doc-detective.json
// starts. docker-hello.spec.json needs Docker, so it skips without it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const samples = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "samples");
const read = (file) => fs.readFileSync(path.join(samples, file), "utf8");
const testFiles = fs.readdirSync(samples).filter((f) => /\.(md|spec\.json|spec\.yaml)$/.test(f));
const urls = testFiles.flatMap((file) => [...read(file).matchAll(/https?:\/\/[^\s"')]+/g)].map(([url]) => ({ file, url })));

describe("samples need no external service", function () {
  it("names only the local sample site", function () {
    assert.ok(urls.length > 0);
    assert.deepEqual(urls.filter(({ url }) => new URL(url).host !== "localhost:8092"), []);
  });

  it("starts the site before every run", function () {
    const { beforeAll } = JSON.parse(read(".doc-detective.json"));
    const { runShell } = JSON.parse(read(beforeAll)).tests[0].steps[0];
    assert.equal(runShell.command, "node site/server.mjs");
    assert.equal(runShell.workingDirectory, ".");
    assert.equal(runShell.background.waitUntil.port, 8092);
  });

  it("skips the Docker sample where Docker isn't installed", function () {
    const { runOn } = JSON.parse(read("docker-hello.spec.json"));
    assert.ok(runOn.every((context) => context.requires === "docker"));
  });

  describe("sample site", function () {
    let server;
    let base;
    before(async function () {
      // SAMPLE_SITE_PORT=0 picks a free port, so a server already on 8092 doesn't matter.
      server = spawn(process.execPath, ["site/server.mjs"], { cwd: samples, env: { ...process.env, SAMPLE_SITE_PORT: "0" } });
      const line = await new Promise((resolve, reject) => {
        server.stdout.once("data", (d) => resolve(String(d)));
        server.once("exit", (code) => reject(new Error(`The sample site exited with code ${code}.`)));
      });
      base = line.match(/http:\/\/localhost:\d+/)[0];
    });
    after(() => server?.kill());

    it("serves every page the samples open", async function () {
      const pages = [...new Set(urls.map(({ url }) => new URL(url).pathname))].filter((p) => !p.startsWith("/api/"));
      for (const page of pages) assert.equal((await fetch(base + page)).status, 200, page);
    });

    it("echoes a JSON body, and answers 404 for a file outside the site", async function () {
      const res = await fetch(`${base}/api/users`, { method: "POST", body: JSON.stringify({ name: "John Doe" }) });
      assert.equal(res.status, 201);
      assert.deepEqual(await res.json(), { name: "John Doe" });
      assert.equal((await fetch(`${base}/..%2fenv`)).status, 404);
      assert.equal((await fetch(`${base}/missing.html`)).status, 404);
    });
  });
});
