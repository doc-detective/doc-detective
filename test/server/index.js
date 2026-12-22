import express from "express";
import bodyParser from "body-parser";
import fs from "node:fs";
import { randomUUID } from "node:crypto";

/**
 * Creates an echo server that can serve static content and echo back API requests
 * @param {Object} options - Configuration options
 * @param {number} [options.port=8092] - Port to run the server on
 * @param {string} [options.staticDir="public"] - Directory to serve static files from
 * @param {Function} [options.modifyResponse] - Function to modify responses before sending
 * @param {string} [options.widgetDir="dist/widget"] - Built widget directory, served at /widget/
 * @returns {Object} Server object with start and stop methods
 */
function createServer(options = {}) {
  const {
    port = 8092,
    staticDir = "public",
    modifyResponse = (req, body) => body,
    widgetDir = "dist/widget",
  } = options;

  const app = express();
  let server = null;

  // Parse JSON and urlencoded bodies
  app.use(bodyParser.json({ limit: "10mb" }));
  app.use(bodyParser.urlencoded({ extended: true }));

  // Serve static files if a directory is provided
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
  }

  // A document that moved (ADR 01299): only the document, so a description
  // looked for beside the old URL isn't there.
  app.get("/moved-widget-arazzo/orders.arazzo.yaml", (req, res) => res.redirect("/widget-arazzo/orders.arazzo.yaml"));

  // The built <doc-detective-run> widget (ADR 01299): demo.html is the index.
  // Checked per request, so a server started before the widget build still
  // serves it once the build lands.
  app.use("/widget", (req, res, next) => {
    if (!fs.existsSync(widgetDir)) return next();
    express.static(widgetDir, { index: "demo.html" })(req, res, next);
  });

  // CORS for the API fixtures (ADR 01299): the widget runs in a browser page on
  // one origin and calls these routes on another. Expose every custom header
  // the echo route sets, or a browser hides them from header assertions.
  app.use(["/api", "/status"], (req, res, next) => {
    res.set({
      "Access-Control-Allow-Origin": "*",
      // `*` doesn't cover Authorization, so name it.
      "Access-Control-Allow-Headers": "*, Authorization",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Expose-Headers":
        "x-server, x-echo-path, x-echo-test, x-echo-authorization",
    });
    if (req.method === "OPTIONS" && req.headers["access-control-request-method"]) {
      return res.sendStatus(204);
    }
    next();
  });

  // Status-code fixture: returns the requested numeric status with a tiny JSON
  // body. Lets integration tests assert checkLink (and similar) behavior
  // against deterministic HTTP responses without setting up a per-test server.
  // Strict /^\d+$/ guard so trailing garbage (e.g. "/status/429abc") is rejected
  // rather than silently parsed as 429 by parseInt.
  app.all("/status/:code", (req, res) => {
    if (!/^\d+$/.test(req.params.code)) {
      return res.status(400).json({ error: "Invalid status code" });
    }
    const code = parseInt(req.params.code, 10);
    if (code < 100 || code > 599) {
      return res.status(400).json({ error: "Invalid status code" });
    }
    res.status(code).json({ status: code });
  });

  // Retry fixture (ADR 01300): per key, returns 503 for `fails` calls (default
  // 2), then 200 with the call count, then starts over. A run that retries
  // until it passes therefore passes on every run; use a fresh key per page
  // load so concurrent runs don't share a count.
  // Unbounded on purpose: the test server is short-lived.
  const flowCalls = new Map();
  app.all("/api/flow/flaky/:key", (req, res) => {
    const fails = Number(req.query.fails ?? 2);
    const n = (flowCalls.get(req.params.key) ?? 0) + 1;
    flowCalls.set(req.params.key, n > fails ? 0 : n);
    res.status(n > fails ? 200 : 503).json({ calls: n });
  });

  // Cookie fixtures: set a cookie on this host, and echo the cookies the
  // browser sends back, so saveCookie/loadCookie specs need no external server.
  app.get("/cookies/set/:name/:value", (req, res) => {
    res.cookie(req.params.name, req.params.value, { path: "/" });
    res.type("text").send("Cookie set.");
  });
  app.get("/cookies", (req, res) => {
    res.type("text").send(req.headers.cookie || "");
  });

  // Sign-in fixture: a password page, then an authenticator-app (TOTP) page, then
  // an account page behind an `httpOnly` session cookie. The user, password, and
  // RFC 6238 test secret are public test values. `/logout` drops the browser's
  // cookie but keeps the session, so a spec can prove that a reloaded cookie signs
  // it back in.
  const pending = new Set();
  const sessions = new Set();
  const readCookie = (req, name) =>
    (req.headers.cookie || "")
      .split("; ")
      .find((pair) => pair.startsWith(`${name}=`))
      ?.slice(name.length + 1);
  const page = (body) => `<!doctype html><html lang="en"><title>Sign-in fixture</title><body>${body}</body></html>`;
  const cookieOptions = { path: "/", httpOnly: true, sameSite: "lax" };

  app.get("/login", (req, res) => {
    res.send(
      page(
        '<form method="post" action="/login"><label>User <input id="user" name="user"></label>' +
          '<label>Password <input id="password" name="password" type="password"></label>' +
          '<button id="sign-in">Sign in</button></form>'
      )
    );
  });
  app.post("/login", (req, res) => {
    if (req.body?.user !== "reader" || req.body?.password !== "test-password") {
      return res.status(401).send(page("<p>Wrong user or password.</p>"));
    }
    const id = randomUUID();
    pending.add(id);
    res.cookie("dd_pending", id, cookieOptions);
    res.redirect(303, "/mfa");
  });
  app.get("/mfa", (req, res) => {
    res.send(
      page(
        '<form method="post" action="/mfa"><label>Code <input id="code" name="code"></label>' +
          '<button id="verify">Verify</button></form>'
      )
    );
  });
  app.post("/mfa", async (req, res) => {
    // Loaded here, so the server still starts before the first build.
    const { totp } = await import("../../dist/core/totp.js");
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    // A CI runner can freeze for up to a minute before it sends the code, so
    // the last four 30-second windows count.
    const codes = [0, 1, 2, 3].map((age) => totp(secret, Date.now() - age * 30_000));
    const id = readCookie(req, "dd_pending");
    if (!pending.has(id) || !codes.includes(req.body?.code)) {
      return res.status(401).send(page("<p>Wrong code.</p>"));
    }
    pending.delete(id);
    const session = randomUUID();
    sessions.add(session);
    res.clearCookie("dd_pending", cookieOptions);
    res.cookie("dd_session", session, cookieOptions);
    res.redirect(303, "/account");
  });
  app.get("/account", (req, res) => {
    if (!sessions.has(readCookie(req, "dd_session"))) {
      return res.status(401).send(page("<p>Signed out</p>"));
    }
    res.send(page("<p>Signed in</p>"));
  });
  app.get("/logout", (req, res) => {
    res.clearCookie("dd_session", cookieOptions);
    res.redirect(303, "/account");
  });

  // Slow page (ADR 01252): answers after a fixed 8 s, so a goTo can outlive
  // its `timeout`. Fixed, not request-controlled, so no caller sets the timer.
  app.get("/slow", (req, res) => {
    setTimeout(() => res.type("html").send("<html><body>Slow page.</body></html>"), 8000);
  });

  // Download fixture (ADR 01231): a small CSV sent as an attachment, so the
  // browser saves it instead of showing it. `name` becomes the file name.
  app.get("/download/:name", (req, res) => {
    if (!/^[\w.-]+$/.test(req.params.name)) {
      return res.status(400).json({ error: "Invalid file name" });
    }
    res.attachment(req.params.name);
    res.type("text/csv").send(`id,name\n1,${req.params.name}\n`);
  });

  // A System One decision endpoint (ADR 01312), so semantic-match fixtures run
  // the whole path without model weights. It answers every question from the
  // text alone, with this rule. Normalize means lowercase, punctuation
  // stripped, whitespace collapsed:
  //   - the state contains `UNSURE`: a middling split, no option at 0.8;
  //   - the state contains `NOT:` followed by the statement: contradiction 0.94;
  //   - the normalized state contains the normalized statement: entailment 0.96;
  //   - otherwise: neutral 0.91.
  // The model `no-such-model` answers 404, as a server that doesn't serve it.
  app.post("/v1/systemone", (req, res) => {
    const { state, questions, model } = req.body || {};
    if (model === "no-such-model") {
      return res.status(404).json({ error: `model "${model}" not found` });
    }
    if (!questions || typeof questions !== "object") {
      return res.status(400).json({ error: "questions is required" });
    }
    const normalize = (text) =>
      String(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
    const text = typeof state === "string" ? state : JSON.stringify(state);
    const answers = {};
    for (const [id, question] of Object.entries(questions)) {
      const statement = normalize(question.instructions);
      let probabilities;
      if (text.includes("UNSURE")) {
        probabilities = { entailment: 0.5, neutral: 0.3, contradiction: 0.2 };
      } else if (normalize(text.replace(/NOT:/g, " notmarker ")).includes(`notmarker ${statement}`)) {
        probabilities = { entailment: 0.02, neutral: 0.04, contradiction: 0.94 };
      } else if (normalize(text).includes(statement)) {
        probabilities = { entailment: 0.96, neutral: 0.03, contradiction: 0.01 };
      } else {
        probabilities = { entailment: 0.05, neutral: 0.91, contradiction: 0.04 };
      }
      answers[id] = { type: "choice", probabilities };
    }
    res.json({ answers });
  });

  // Endpoint for testing DOC_DETECTIVE_API - returns resolved tests
  // IMPORTANT: Must be registered before the catch-all /api/:path route
  app.get("/api/resolved-tests", (req, res) => {
    try {
      // Check for x-runner-token header
      const token = req.headers['x-runner-token'];

      if (!token || token !== 'test-token-123') {
        return res.status(401).json({ error: "Unauthorized" });
      }

      // Return a valid resolvedTests object
      const resolvedTests = {
        "resolvedTestsId": "api-resolved-tests-id",
        "config": {
          "logLevel": "info"
        },
        "specs": [
          {
            "specId": "api-spec",
            "tests": [
              {
                "testId": "api-test",
                "contexts": [
                  {
                    "contextId": "api-context",
                    "steps": [
                      {
                        "stepId": "step-1",
                        "checkLink": `http://localhost:${port}`
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      };

      res.json(resolvedTests);
    } catch (error) {
      console.error("Error processing resolved tests request:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  // Echo API endpoint that returns the request body (catch-all). Matches any
  // number of path segments after /api/ (e.g. /api/users, /api/users/2,
  // /api/users/2/orders/5) so docs examples that mirror a real multi-segment
  // REST API (reqres.in-style /api/users/:id) can point straight at this
  // fixture instead of being adapted to a single hyphenated segment.
  app.all("/api/{*splat}", (req, res) => {
    try {
      const requestBody = req.method === "GET" ? req.query : req.body;
      const modifiedResponse = modifyResponse(req, requestBody);
      console.log("Request:", {
        Method: req.method,
        Path: req.path,
        Query: req.query,
        Headers: req.headers,
        Body: req.body,
      });

      res.set("x-server", "doc-detective-echo-server");
      // Reflects the resolved request path (post-substitution, e.g. after a
      // captured $VARIABLE lands in the URL) as a header rather than a body
      // field, so tests can assert real path-segment substitution happened
      // without adding a field that would trip an allowAdditionalFields:false
      // check on the echoed body.
      res.set("x-echo-path", req.path);
      // Reflects the X-Test request header, so a spec can assert a header it sent.
      if (req.headers["x-test"]) res.set("x-echo-test", req.headers["x-test"]);
      // Reflects the Authorization header, so a masking fixture can check that a
      // Basic token the server echoes back is masked (ADR 01178).
      if (req.headers.authorization) res.set("x-echo-authorization", req.headers.authorization);

      console.log("Response:", { Body: modifiedResponse });

      res.json(modifiedResponse);
    } catch (error) {
      console.error("Error processing request:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  return {
    /**
     * Start the server
     * @returns {Promise} Promise that resolves with the server address
     */

    start: () => {
      return new Promise((resolve, reject) => {
        try {
          server = app.listen(port, () => {
            const serverAddress = `http://localhost:${port}`;
            console.log(`Echo server running at ${serverAddress}`);
            resolve(serverAddress);
          });

          server.on("error", (error) => {
            console.error(`Failed to start server: ${error.message}`);
            reject(error);
          });
        } catch (error) {
          console.error(`Error setting up server: ${error.message}`);
          reject(error);
        }
      });
    },

    /**
     * Stop the server
     * @returns {Promise} Promise that resolves when server is stopped
     */
    stop: () => {
      return new Promise((resolve, reject) => {
        if (server) {
          server.close((error) => {
            if (error) {
              console.error("Error stopping server:", error);
              reject(error);
            } else {
              console.log("Echo server stopped");
              server = null;
              resolve();
            }
          });
        } else {
          resolve();
        }
      });
    },

    /**
     * Get the Express app instance
     * @returns {Object} Express app
     */
    getApp: () => app,
  };
}

// Export the function
export { createServer };
