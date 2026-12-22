import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runTests } from "../dist/core/index.js";

// The real decision model (ADR 01312): the default, `nemotron-3.5-decision-8b`
// in process. It downloads 5.2 GB on first use and installs node-llama-cpp, so
// it runs only with DOC_DETECTIVE_LIVE_SEMANTIC set, by hand before merge.
// DOC_DETECTIVE_CACHE_DIR picks the cache whose inference/models holds the
// weights.
describe("runShell stdio semanticMatch, live (ADR 01312)", function () {
  this.timeout(60 * 60 * 1000);
  before(function () {
    if (!process.env.DOC_DETECTIVE_LIVE_SEMANTIC) this.skip();
  });

  it("passes a clearly entailed statement and fails a clearly contradicted one", async function () {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-live-"));
    const input = path.join(tempDir, "live.spec.json");
    const statement = "Paris is the capital of France.";
    fs.writeFileSync(
      input,
      JSON.stringify({
        tests: [
          {
            steps: [
              { runShell: { command: "echo 'The capital of France is Paris, a city on the Seine.'", stdio: { semanticMatch: statement } } },
              { runShell: { command: "echo 'France has no capital; Paris is a small village in Texas.'", stdio: { semanticMatch: statement } } },
            ],
          },
        ],
      })
    );
    try {
      const result = await runTests({ input, logLevel: "info", autoScreenshot: false, autoRecord: false, exitOnFail: false });
      const [entailed, contradicted] = result.specs[0].tests[0].contexts[0].steps;
      console.log(JSON.stringify([entailed, contradicted].map((s) => [s.result, s.resultDescription, s.outputs.semanticMatch]), null, 2));
      assert.equal(entailed.result, "PASS", entailed.resultDescription);
      assert.equal(entailed.outputs.semanticMatch.verdict, "entailment");
      assert.equal(entailed.outputs.semanticMatch.model, "nemotron-3.5-decision-8b");
      assert.equal(contradicted.result, "FAIL", contradicted.resultDescription);
      assert.equal(contradicted.outputs.semanticMatch.verdict, "contradiction");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("passes an httpRequest mock response whose answer is clearly entailed (ADR 01313)", async function () {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "semantic-live-http-"));
    const input = path.join(tempDir, "live-http.spec.json");
    const openApi = {
      openapi: "3.0.0",
      info: { title: "Ask", version: "1.0.0" },
      servers: [{ url: "http://localhost:1" }],
      paths: {
        "/ask": {
          post: {
            operationId: "ask",
            responses: {
              200: {
                description: "An answer.",
                content: {
                  "application/json": {
                    example: { answer: "A vector database stores embeddings, numeric vectors for text or images, and finds the items most similar to a query." },
                  },
                },
              },
            },
          },
        },
      },
    };
    fs.writeFileSync(path.join(tempDir, "ask.openapi.json"), JSON.stringify(openApi));
    fs.writeFileSync(
      input,
      JSON.stringify({
        tests: [
          {
            steps: [
              {
                httpRequest: {
                  openApi: { descriptionPath: "./ask.openapi.json", operationId: "ask", mockResponse: true },
                  response: { semanticMatch: { answer: "Explains that a vector database stores embeddings and finds similar items." } },
                },
              },
            ],
          },
        ],
      })
    );
    try {
      const result = await runTests({ input, logLevel: "info", autoScreenshot: false, autoRecord: false, exitOnFail: false });
      const [step] = result.specs[0].tests[0].contexts[0].steps;
      console.log(JSON.stringify([step.result, step.resultDescription, step.outputs.semanticMatch], null, 2));
      assert.equal(step.result, "PASS", step.resultDescription);
      assert.equal(step.outputs.semanticMatch.answer.verdict, "entailment");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
