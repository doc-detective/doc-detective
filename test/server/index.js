import express from "express";
import bodyParser from "body-parser";
import fs from "node:fs";

/**
 * Creates an echo server that can serve static content and echo back API requests
 * @param {Object} options - Configuration options
 * @param {number} [options.port=8092] - Port to run the server on
 * @param {string} [options.staticDir="public"] - Directory to serve static files from
 * @param {Function} [options.modifyResponse] - Function to modify responses before sending
 * @returns {Object} Server object with start and stop methods
 */
function createServer(options = {}) {
  const {
    port = 8092,
    staticDir = "public",
    modifyResponse = (req, body) => body,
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

  // Cookie fixtures: set a cookie on this host, and echo the cookies the
  // browser sends back, so saveCookie/loadCookie specs need no external server.
  app.get("/cookies/set/:name/:value", (req, res) => {
    res.cookie(req.params.name, req.params.value, { path: "/" });
    res.type("text").send("Cookie set.");
  });
  app.get("/cookies", (req, res) => {
    res.type("text").send(req.headers.cookie || "");
  });

  // Slow page (ADR 01250): answers after `ms` milliseconds, at most 10 s, so a
  // goTo can outlive its `timeout`.
  app.get("/slow/:ms", (req, res) => {
    const ms = Math.min(parseInt(req.params.ms, 10) || 0, 10000);
    setTimeout(() => res.type("html").send("<html><body>Slow page.</body></html>"), ms);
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
