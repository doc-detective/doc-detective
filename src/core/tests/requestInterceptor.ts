/**
 * Request mocks for Chrome over its own DevTools endpoint (ADR 01257).
 *
 * A WebDriver BiDi intercept makes Chrome pause every request of the session,
 * page loads included, and Chrome sometimes never continues one. Here CDP
 * `Fetch` gets one pattern per mock, so only requests that can match a mock
 * are ever paused.
 */

import { redactUrlForOutput } from "../utils.js";

export { connectDevTools, createInterceptor, cdpUrlPattern };
export type { DevTools, Interceptor, Mock };

const TIMEOUT_MS = 10000;

type DevTools = {
  /** Called for each request Chrome paused, with the session that paused it. */
  onPaused?: (event: any, sessionId?: string) => Promise<void>;
  /** Without a `sessionId` the command goes to the browser itself. */
  send(method: string, params?: object, sessionId?: string): Promise<any>;
  close(): void;
};

type Mock = {
  pattern: { test(url: string): boolean; hostname: string; pathname: string };
  method?: string;
  /** Picks the answer. Called once for each request this mock answers. */
  respond(): { statusCode?: number; headers?: Record<string, string>; body?: any };
};

type Interceptor = {
  /** Add mocks by key. A key already in use is replaced. */
  add(mocks: Map<string, Mock>): Promise<void>;
  close(): void;
};

/** Open a DevTools connection to the Chrome that `driver` controls. */
async function connectDevTools(driver: any): Promise<DevTools> {
  const address = driver.capabilities?.["goog:chromeOptions"]?.debuggerAddress;
  if (!address) throw new Error("The session reports no `debuggerAddress`.");
  const response = await fetch(`http://${address}/json/version`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const { webSocketDebuggerUrl } = (await response.json()) as { webSocketDebuggerUrl: string };
  const socket = new WebSocket(webSocketDebuggerUrl);

  const pending = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
  let lastId = 0;
  const devTools: DevTools = {
    send(method, params = {}, sessionId) {
      return new Promise((resolve, reject) => {
        // A send on a closed socket is dropped silently, so reject it here.
        if (socket.readyState !== WebSocket.OPEN) return reject(new Error("The DevTools connection is closed."));
        const id = ++lastId;
        const settle = (action: () => void) => {
          clearTimeout(timer);
          pending.delete(id);
          action();
        };
        const timer = setTimeout(() => settle(() => reject(new Error(`${method} timed out.`))), TIMEOUT_MS);
        pending.set(id, {
          resolve: (result) => settle(() => resolve(result)),
          reject: (error) => settle(() => reject(error)),
        });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    },
    close: () => socket.close(),
  };
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
    if (message.method === "Fetch.requestPaused") {
      void devTools.onPaused?.(message.params, message.sessionId);
    } else if (message.error) {
      pending.get(message.id)?.reject(new Error(message.error.message));
    } else {
      pending.get(message.id)?.resolve(message.result);
    }
  });
  socket.addEventListener("close", () => {
    for (const { reject } of [...pending.values()]) reject(new Error("The DevTools connection closed."));
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("The DevTools connection timed out."));
    }, TIMEOUT_MS);
    const done = (settle: () => void) => () => {
      clearTimeout(timer);
      settle();
    };
    socket.addEventListener("open", done(resolve), { once: true });
    socket.addEventListener("error", done(() => reject(new Error("The DevTools connection failed."))), { once: true });
  });
  return devTools;
}

/** Answer requests from a set of mocks. Every other request continues untouched. */
function createInterceptor(devTools: DevTools, debug: (message: string) => void): Interceptor {
  // Insertion order is age, and the oldest matching mock answers.
  const mocks = new Map<string, Mock>();
  // Attached page, frame and service worker sessions. Filled by the first add().
  let sessions: string[] | undefined;

  devTools.onPaused = async ({ requestId, request, resourceType }, sessionId) => {
    // A pause with no answer line after it is where Chrome or the answer hung.
    const started = Date.now();
    const answered = (how: string) => debug(`mockRequest ${how} ${requestId} in ${Date.now() - started} ms.`);
    try {
      const url = request.url + (request.urlFragment ?? "");
      debug(
        `mockRequest paused ${requestId} (${resourceType}) on ${sessionId ? `session ${sessionId}` : "the browser"}: ${redactUrlForOutput(url)}`
      );
      const mock = [...mocks.values()].find(
        ({ pattern, method }) => (!method || method === request.method.toUpperCase()) && pattern.test(url)
      );
      if (!mock) {
        await devTools.send("Fetch.continueRequest", { requestId }, sessionId);
        answered("continued");
        return;
      }
      const { statusCode = 200, headers = {}, body } = mock.respond();
      await devTools.send(
        "Fetch.fulfillRequest",
        {
          requestId,
          responseCode: statusCode,
          responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
          ...(body ? { body: toBytes(body).toString("base64") } : {}),
        },
        sessionId
      );
      answered("fulfilled");
    } catch (error: any) {
      // The request may be gone, because its page closed. If it isn't, fail
      // it: a request left paused hangs its page.
      debug(`mockRequest couldn't answer ${requestId}: ${error?.message ?? error}`);
      await devTools.send("Fetch.failRequest", { requestId, errorReason: "Failed" }, sessionId).catch(() => {});
    }
  };

  const enable = (sessionId?: string) =>
    devTools.send(
      "Fetch.enable",
      {
        patterns: [...mocks.values()].map(({ pattern }) => ({
          urlPattern: cdpUrlPattern(pattern),
          requestStage: "Request",
        })),
      },
      sessionId
    );

  // A target that closes meanwhile has no requests to mock.
  const skipTarget = (error: any) => debug(`mockRequest skipped a target: ${error?.message ?? error}`);

  const attachToOpenTargets = async () => {
    const attached: string[] = [];
    const { targetInfos } = await devTools.send("Target.getTargets");
    for (const { type, targetId } of targetInfos) {
      if (!["page", "iframe", "service_worker"].includes(type)) continue;
      await devTools
        .send("Target.attachToTarget", { targetId, flatten: true })
        .then(({ sessionId }) => attached.push(sessionId), skipTarget);
    }
    return attached;
  };

  return {
    async add(added) {
      for (const [key, mock] of added) {
        mocks.delete(key); // A replacement is the newest mock.
        mocks.set(key, mock);
      }
      // The browser covers every page, frame and worker that opens from now on.
      await enable();
      // It doesn't reach documents that are already loaded. Their own targets do,
      // and a page's target covers its dedicated workers.
      sessions ??= await attachToOpenTargets();
      for (const sessionId of sessions) {
        await enable(sessionId).catch(skipTarget);
      }
    },
    close: () => devTools.close(),
  };
}

function toBytes(body: any): Buffer {
  if (Buffer.isBuffer(body)) return body;
  return Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
}

/**
 * The CDP `urlPattern` for a mock. CDP knows only `*` and `?`, so this covers
 * at least what `pattern` matches, and `pattern` decides each paused request.
 */
function cdpUrlPattern({ hostname, pathname }: { hostname: string; pathname: string }): string {
  const widen = (part: string) => {
    // Keep literals and `*`. Cut before any other URLPattern syntax, and before
    // the `/` or `*` in front of it, which a `?` modifier makes optional.
    const cut = part.search(/[\\:(){}?+[\]]/);
    return cut === -1 ? part : part.slice(0, cut).replace(/[/*]+$/, "");
  };
  return `*${widen(hostname)}*${widen(pathname)}*`.replace(/\*{2,}/g, "*");
}
