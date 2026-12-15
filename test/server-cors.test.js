import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server/index.js";

// The test server answers cross-origin requests on /api/* and /status/*, so the
// <doc-detective-run> widget (served from 8092) can call the 8093 API from a
// real browser (ADR 01298). Its own server on port 0, so it never contends
// with the shared 8092/8093 listeners.
describe("test server CORS", function () {
  let listener;
  let base;
  let widgetDir;

  before(async () => {
    widgetDir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-widget-"));
    fs.writeFileSync(path.join(widgetDir, "demo.html"), "<!doctype html><title>demo</title>");
    fs.writeFileSync(path.join(widgetDir, "doc-detective-widget.js"), "export {};");
    const app = createServer({ staticDir: null, widgetDir }).getApp();
    await new Promise((resolve) => {
      listener = app.listen(0, resolve);
    });
    base = `http://localhost:${listener.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => listener.close(resolve));
    fs.rmSync(widgetDir, { recursive: true, force: true });
  });

  for (const route of ["/api/orders", "/status/200"]) {
    it(`sends CORS headers on ${route}`, async () => {
      const res = await fetch(`${base}${route}`, { headers: { Origin: "http://docs.example" } });
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      const exposed = res.headers.get("access-control-expose-headers") || "";
      for (const name of ["x-server", "x-echo-path", "x-echo-test", "x-echo-authorization"]) {
        assert.ok(exposed.toLowerCase().includes(name), `expose-headers lacks ${name}: ${exposed}`);
      }
    });

    it(`answers an OPTIONS preflight on ${route} with 204`, async () => {
      const res = await fetch(`${base}${route}`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://docs.example",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type,x-test",
        },
      });
      assert.equal(res.status, 204);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
      assert.equal(res.headers.get("access-control-allow-headers"), "*, Authorization");
      assert.match(res.headers.get("access-control-allow-methods") || "", /POST/);
      assert.match(res.headers.get("access-control-allow-methods") || "", /DELETE/);
    });
  }

  it("leaves other routes without CORS headers", async () => {
    const res = await fetch(`${base}/cookies`);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });

  it("still echoes a non-preflight request body", async () => {
    const res = await fetch(`${base}/api/orders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "widget" }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { name: "widget" });
  });

  it("serves the built widget under /widget/", async () => {
    const index = await fetch(`${base}/widget/`);
    assert.equal(index.status, 200);
    assert.match(await index.text(), /<title>demo<\/title>/);
    const script = await fetch(`${base}/widget/doc-detective-widget.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") || "", /javascript/);
  });
});
