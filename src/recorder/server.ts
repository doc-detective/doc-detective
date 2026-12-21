// The Recorder window's local server (ADR 01270): serves the recorder page and
// a token-guarded API on 127.0.0.1 for the length of one `record` run.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { eventsToSteps, passwordVariables, variablesNotice } from "./steps.js";
import { suggestUses, actionsFor } from "./suggest.js";
import { flatten, hitTest, LOCATOR_KEYS } from "./inspect/tree.js";
import { createRunControl, openingSteps } from "./runControl.js";
import { testChoices } from "./specFile.js";
import { validate } from "../common/src/validate.js";
import { toEditorErrors } from "../common/src/editor/model.js";
import { diag } from "../cliOutput.js";

const PAGE_DIR = fileURLToPath(new URL("./page/", import.meta.url));
const STATIC: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/host.js": ["host.js", "text/javascript; charset=utf-8"],
  "/editor.js": ["editor.js", "text/javascript; charset=utf-8"],
};
// The page's copy of the recorder helpers, as classic-script globals.
const RECORDER_JS =
  `var eventsToSteps = ${eventsToSteps.toString()};\n` +
  `var passwordVariables = ${passwordVariables.toString()};\n` +
  `var variablesNotice = ${variablesNotice.toString()};\n` +
  `var suggestUses = ${suggestUses.toString()};\n` +
  `var actionsFor = ${actionsFor.toString()};\n` +
  `var flatten = ${flatten.toString()};\n` +
  `var hitTest = ${hitTest.toString()};\n` +
  `var LOCATOR_KEYS = ${JSON.stringify(LOCATOR_KEYS)};\n` +
  // Run control runs in the page (ADR 01284), each step through Try it's runner.
  `var createRunControl = ${createRunControl.toString()};\n` +
  `var openingSteps = ${openingSteps.toString()};\n` +
  `var testChoices = ${testChoices.toString()};\n`;

export interface EditorServer {
  url: string;
  token: string;
  addEvents(events: any[]): void;
  takePickRequest(): boolean;
  /** Marks the recording stopped, so the page stops showing it as live. */
  stop(): void;
  /** A status line for the page to show once, such as which tab is recorded (ADR 01289). */
  notice(text: string): void;
  draft(): any;
  saved: Promise<any>;
  close(): Promise<void>;
}

export function saveProblem(spec: any): string | null {
  const steps = (spec?.tests || []).flatMap((t: any) => t?.steps || []);
  if (!steps.length) return "Couldn't save: the test has no steps.";
  const result = validate({ schemaKey: "spec_v3", object: spec, structuredErrors: true });
  if (result.valid) return null;
  const [first] = toEditorErrors(result.errorObjects || []);
  return `Couldn't save: the test isn't valid. ${first ? first.message : "It doesn't match the spec schema."}`;
}

export async function startEditorServer({
  output,
  inspect,
  recording,
  run,
  opened,
}: {
  output: string;
  // `inspect --input` (ADR 01284): the spec, and the chosen test's index, or null to ask.
  // `alreadyOpen`: the JSON of each startSurface step for the app `--app` started, which the
  // opening run counts as already run.
  opened?: { spec: any; test: number | null; alreadyOpen?: string[] };
  // The inspector's session (ADR 01271), answering `/api/inspect`.
  inspect?: { handle(request: any): Promise<any>; surfaces(): any[] };
  // `record --app` (ADR 01272): the inspect session, plus recorded events.
  recording?: boolean;
  // `record <url>` (ADR 01283): runs one step on the page for Try it and Run and add.
  // `tryIt`: Try it's step, which isn't in the test. `test`: the index of the test the window shows.
  run?: (step: any, options?: { tryIt?: boolean; test?: number }) => Promise<{ ok: boolean; message?: string; reason?: string }>;
}): Promise<EditorServer> {
  // Only what the page uses, not the file's path or format.
  const page = opened
    ? { opened: { spec: opened.spec, test: opened.test, ...(opened.alreadyOpen?.length ? { alreadyOpen: opened.alreadyOpen } : {}) } }
    : {};
  const token = crypto.randomBytes(24).toString("hex");
  const tokenBuf = Buffer.from(token);
  const events: any[] = [];
  let pick: any = null;
  let picks = 0;
  let pickRequested = false;
  let draft: any = null;
  let live = true; // Until the record loop stops.
  let notice: { id: number; text: string } | null = null;
  let resolveSaved!: (spec: any) => void;
  const saved = new Promise<any>((r) => (resolveSaved = r));
  // Each page file is read once per server, without blocking (editor.js is large).
  const pages = new Map<string, Promise<Buffer>>();
  const readPage = (name: string) => {
    if (!pages.has(name)) pages.set(name, fs.promises.readFile(path.join(PAGE_DIR, name)));
    return pages.get(name)!;
  };

  const send = (res: http.ServerResponse, status: number, body: any, type = "application/json") => {
    // No Referer from the page, so nothing it links to learns the server's address.
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", "referrer-policy": "no-referrer" });
    res.end(type === "application/json" ? JSON.stringify(body) : body);
  };
  const TOO_LARGE = new Error("too large");
  // A spec or event batch is a few KB; 1 MB is generous and still bounds a hostile body.
  const MAX_BODY_BYTES = 1_000_000;
  const readJson = (req: http.IncomingMessage): Promise<any> =>
    new Promise((resolve, reject) => {
      let data = "";
      let size = 0;
      // Drain an oversized body without keeping it, so the 413 reaches the client.
      req.on("data", (c: Buffer) => {
        size += c.length;
        if (size <= MAX_BODY_BYTES) data += c;
      });
      req.on("error", reject);
      req.on("end", () => {
        if (size > MAX_BODY_BYTES) return reject(TOO_LARGE);
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch (error) {
          reject(error);
        }
      });
    });

  const server = http.createServer((req, res) =>
    handle(req, res).catch((error) => {
      // Unexpected, so say what went wrong where a bug report can quote it.
      diag(`Couldn't handle a recorder request: ${error?.message || "an unknown error"}.`);
      if (res.headersSent) return res.destroy();
      send(res, 500, { message: "Couldn't handle the request: the recorder server hit an unexpected error." });
    })
  );
  const handle = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const { pathname, searchParams } = new URL(req.url || "/", "http://x");
    if (!pathname.startsWith("/api/")) {
      if (pathname === "/recorder.js") return send(res, 200, RECORDER_JS, "text/javascript; charset=utf-8");
      const file = STATIC[pathname];
      if (!file) return send(res, 404, "Not found.", "text/plain");
      return send(res, 200, await readPage(file[0]), file[1]);
    }
    // Only the Recorder page itself may call the API: a page opened during the
    // recording, or a rebound DNS name, is refused even if it learned the token.
    const own = `127.0.0.1:${port}`;
    const site = req.headers["sec-fetch-site"];
    if (
      req.headers.host !== own ||
      (req.headers.origin !== undefined && req.headers.origin !== `http://${own}`) ||
      (site !== undefined && site !== "same-origin" && site !== "none")
    )
      return send(res, 403, { message: "Couldn't use the recorder API: the request came from another site." });
    const given = Buffer.from(String(req.headers["x-dd-token"] || ""));
    if (given.length !== tokenBuf.length || !crypto.timingSafeEqual(given, tokenBuf))
      return send(res, 403, { message: "Couldn't use the recorder API: the token is missing or wrong." });
    let body: any;
    try {
      body = req.method === "POST" ? await readJson(req) : undefined;
    } catch (error) {
      if (error === TOO_LARGE)
        return send(res, 413, { message: "Couldn't read the request: it's larger than 1 MB." });
      return send(res, 400, { message: "Couldn't read the request: it isn't JSON." });
    }
    switch (pathname) {
      case "/api/state": {
        // The page sends how many events it has, and gets only the rest.
        const since = { events: events.slice(Math.max(Number(searchParams.get("since")) || 0, 0)), total: events.length };
        return send(
          res,
          200,
          inspect
            ? { mode: "inspect", ...since, pick, output, recording: !!recording && live, surfaces: inspect.surfaces(), ...page }
            : { mode: "record", ...since, pick, output, recording: live, run: !!run, notice, ...page }
        );
      }
      case "/api/run":
        if (!run || req.method !== "POST") break;
        return send(res, 200, await run(body?.step, { ...(body?.tryIt === true ? { tryIt: true } : {}), ...(Number.isInteger(body?.test) ? { test: body.test } : {}) }));
      case "/api/screenshot": {
        if (!inspect) break;
        const shot = await inspect.handle({ op: "screenshot", surface: searchParams.get("surface") ?? undefined });
        if (!shot.ok) return send(res, 400, { message: shot.message });
        return send(res, 200, await fs.promises.readFile(shot.result.path), "image/png");
      }
      case "/api/pick":
        pickRequested = true;
        return send(res, 200, {});
      case "/api/draft":
        draft = body;
        return send(res, 200, {});
      case "/api/save": {
        const problem = saveProblem(body);
        if (problem) return send(res, 400, { message: problem });
        draft = body;
        resolveSaved(body);
        return send(res, 200, { output });
      }
      case "/api/inspect": {
        if (!inspect || req.method !== "POST") break;
        const response = await inspect.handle(body);
        // The window's Save ends the run, like `/api/save` does.
        if (body?.op === "save" && response.ok) resolveSaved(body.spec ?? null);
        return send(res, 200, response);
      }
    }
    return send(res, 404, { message: "Couldn't find that API." });
  };
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as import("node:net").AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/?token=${token}`,
    token,
    addEvents(incoming) {
      for (const event of incoming) {
        if (event?.type === "pick") pick = { id: ++picks, element: event.element };
        else events.push(event);
      }
    },
    takePickRequest() {
      const was = pickRequested;
      pickRequested = false;
      return was;
    },
    stop() {
      live = false;
    },
    notice(text) {
      notice = { id: (notice?.id ?? 0) + 1, text };
    },
    draft: () => draft,
    saved,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
