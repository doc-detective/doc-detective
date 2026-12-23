// The sample site that the samples test. It serves the pages in this folder and
// echoes the JSON body of any /api/ request. .doc-detective.json starts it before
// each run, and Doc Detective stops it when the run ends. It needs only Node.js.
// To start it yourself, run: node site/server.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

// Every page in this folder, by its URL path. Requests only look up this list,
// so they can't reach another file.
const site = import.meta.dirname;
const pages = new Map(
  fs.readdirSync(site)
    .filter((file) => file.endsWith(".html"))
    .map((file) => [`/${file}`, fs.readFileSync(path.join(site, file))])
);
pages.set("/", pages.get("/index.html"));

const send = (res, status, type, body) => res.writeHead(status, { "Content-Type": `${type}; charset=utf-8` }).end(body);

const server = http.createServer((req, res) => {
  const pathname = req.url.split("?")[0];

  if (pathname.startsWith("/api/")) {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => send(res, req.method === "POST" ? 201 : 200, "application/json", Buffer.concat(chunks).toString() || "{}"));
    return;
  }

  const page = pages.get(pathname);
  if (page) send(res, 200, "text/html", page);
  else send(res, 404, "text/plain", "Not found.");
});

// Only this computer can reach the site.
server.listen(Number(process.env.SAMPLE_SITE_PORT ?? 8092), "127.0.0.1", () => {
  console.log(`Sample site running at http://localhost:${server.address().port}`);
});
