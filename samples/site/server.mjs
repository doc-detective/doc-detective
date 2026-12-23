// The sample site that the samples test. It serves the pages in this folder and
// echoes the JSON body of any /api/ request. .doc-detective.json starts it before
// each run, and Doc Detective stops it when the run ends. It needs only Node.js.
// To start it yourself, run: node site/server.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const site = import.meta.dirname;

const send = (res, status, type, body) => res.writeHead(status, { "Content-Type": `${type}; charset=utf-8` }).end(body);

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://localhost");

  if (pathname.startsWith("/api/")) {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => send(res, req.method === "POST" ? 201 : 200, "application/json", Buffer.concat(chunks).toString() || "{}"));
    return;
  }

  // Only the .html pages directly in this folder.
  const page = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!/^[a-z-]+\.html$/.test(page) || !fs.existsSync(path.join(site, page))) return send(res, 404, "text/plain", "Not found.");
  send(res, 200, "text/html", fs.readFileSync(path.join(site, page)));
});

// Only this computer can reach the site.
server.listen(Number(process.env.PORT ?? 8092), "127.0.0.1", () => {
  console.log(`Sample site running at http://localhost:${server.address().port}`);
});
