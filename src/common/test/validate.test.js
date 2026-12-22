import { expect } from "chai";
import { validate, transformToSchemaKey, v2DeprecationWarning } from "../dist/validate.js";
import { schemas } from "../dist/index.js";

  describe("validate", function () {
    describe("input validation", function () {
      it("should throw error when schemaKey is missing", function () {
        expect(() => validate({ object: { test: "value" } })).to.throw(
          "Schema key is required."
        );
      });

      it("should throw error when schemaKey is null", function () {
        expect(() => validate({ schemaKey: null, object: { test: "value" } })).to.throw(
          "Schema key is required."
        );
      });

      it("should throw error when schemaKey is empty string", function () {
        expect(() => validate({ schemaKey: "", object: { test: "value" } })).to.throw(
          "Schema key is required."
        );
      });

      it("should throw error when object is missing", function () {
        expect(() => validate({ schemaKey: "step_v3" })).to.throw(
          "Object is required."
        );
      });

      it("should throw error when object is null", function () {
        expect(() => validate({ schemaKey: "step_v3", object: null })).to.throw(
          "Object is required."
        );
      });
    });

    describe("strict mode logging", function () {
      it("should not log Ajv strict-mode warnings while compiling schemas", async function () {
        this.timeout(60000);
        // Fresh module instance so schemas compile here, not from an earlier test's cache.
        const fresh = await import(`../dist/validate.js?strict-logging-${Date.now()}`);
        const { schemas } = await import("../dist/schemas/index.js");
        const logged = [];
        const original = { warn: console.warn, log: console.log, error: console.error };
        console.warn = (...args) => logged.push(args.join(" "));
        console.log = (...args) => logged.push(args.join(" "));
        console.error = (...args) => logged.push(args.join(" "));
        try {
          for (const schemaKey of Object.keys(schemas)) {
            try {
              fresh.validate({ schemaKey, object: {} });
            } catch {
              // Only compile-time logging matters here, not validation outcomes.
            }
          }
        } finally {
          Object.assign(console, original);
        }
        expect(logged.filter((line) => line.includes("strict mode"))).to.deep.equal([]);
      });
    });

    describe("schema not found", function () {
      it("should return error when schema key does not exist", function () {
        const result = validate({
          schemaKey: "nonexistent_schema",
          object: { test: "value" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.equal("Schema not found: nonexistent_schema");
        expect(result.object).to.deep.equal({ test: "value" });
      });

      it("should not treat inherited object keys as schema keys", function () {
        const result = validate({
          schemaKey: "constructor",
          object: { test: "value" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.equal("Schema not found: constructor");
      });
    });

    describe("valid objects", function () {
      it("should validate a valid step_v3 object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com" } },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.goTo.url).to.equal("https://example.com");
      });

      it("accepts an inline JSON Schema in httpRequest.response.schema", function () {
        const schema = {
          type: "object",
          properties: { id: { type: "string", format: "uuid" } },
        };
        const result = validate({
          schemaKey: "step_v3",
          object: {
            httpRequest: {
              url: "https://example.com",
              response: { schema: structuredClone(schema) },
            },
          },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.httpRequest.response.schema).to.deep.equal(schema);
      });

      it("rejects a non-object httpRequest.response.schema", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            httpRequest: {
              url: "https://example.com",
              response: { schema: "object" },
            },
          },
        });

        expect(result.valid).to.be.false;
      });

      it("should validate a valid config_v3 object", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { input: "./docs" },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a config_v3 object with testFilter and specFilter as arrays of strings", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {
            testFilter: ["smoke", "login"],
            specFilter: ["auth"],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.testFilter).to.deep.equal(["smoke", "login"]);
        expect(result.object.specFilter).to.deep.equal(["auth"]);
      });

      it("should reject a config_v3 object whose testFilter is a bare string", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { testFilter: "smoke" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("testFilter");
      });

      it("should reject a config_v3 object whose testFilter contains a whitespace-only entry", function () {
        // A whitespace-only pattern would compile to a regex that matches
        // almost anything containing whitespace — never the user's intent.
        // Rejecting at validation time is clearer than silently dropping it
        // at runtime (which compileFilter also does as defense-in-depth).
        const result = validate({
          schemaKey: "config_v3",
          object: { testFilter: ["   "] },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a config_v3 object whose specFilter contains a whitespace-only entry", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { specFilter: ["\t\n"] },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should validate a config_v3 object with ignore as an array of glob patterns", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { ignore: ["docs/drafts/**", "**/*.draft.md"] },
        });

        expect(result.valid).to.be.true;
        expect(result.object.ignore).to.deep.equal(["docs/drafts/**", "**/*.draft.md"]);
      });

      it("should reject a config_v3 object whose ignore is a bare string", function () {
        const result = validate({ schemaKey: "config_v3", object: { ignore: "docs/drafts/**" } });

        expect(result.valid).to.be.false;
        expect(result.errors).to.include("ignore");
      });

      it("should reject a config_v3 object whose ignore contains an empty or whitespace-only entry", function () {
        for (const entry of ["", "  "]) {
          const result = validate({ schemaKey: "config_v3", object: { ignore: [entry] } });
          expect(result.valid, JSON.stringify(entry)).to.be.false;
        }
      });

      it("should validate a config_v3 object with autoScreenshot set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { autoScreenshot: true },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.autoScreenshot).to.equal(true);
      });

      it("should leave autoScreenshot unset, so the runner can treat unset as on", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {},
        });

        expect(result.valid).to.be.true;
        expect(result.object.autoScreenshot).to.equal(undefined);
      });

      it("should reject a config_v3 object whose autoScreenshot is not a boolean", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { autoScreenshot: "yes" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("autoScreenshot");
      });

      it("should validate each verification.write mode and default it to existing", function () {
        for (const write of ["existing", true, false]) {
          const result = validate({ schemaKey: "config_v3", object: { verification: { write } } });
          expect(result.valid, String(write)).to.be.true;
          expect(result.object.verification.write).to.equal(write);
        }
        const unset = validate({ schemaKey: "config_v3", object: {} });
        expect(unset.object.verification).to.deep.equal({ write: "existing" });
      });

      it("should reject an unknown verification.write mode", function () {
        const result = validate({ schemaKey: "config_v3", object: { verification: { write: "always" } } });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("verification");
      });

      it("should validate spec_v3 and test_v3 objects with autoScreenshot overrides", function () {
        const result = validate({
          schemaKey: "spec_v3",
          object: {
            autoScreenshot: true,
            tests: [
              {
                autoScreenshot: false,
                steps: [{ goTo: { url: "https://example.com" } }],
              },
            ],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.autoScreenshot).to.equal(true);
        expect(result.object.tests[0].autoScreenshot).to.equal(false);
      });

      it("should not default autoScreenshot on specs or tests when unset", function () {
        // No schema default at the spec/test levels — an absent value must
        // stay absent so the runtime can defer to the config level.
        const result = validate({
          schemaKey: "spec_v3",
          object: {
            tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.autoScreenshot).to.equal(undefined);
        expect(result.object.tests[0].autoScreenshot).to.equal(undefined);
      });

      it("should reject a test_v3 object whose autoScreenshot is not a boolean", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            autoScreenshot: "yes",
            steps: [{ goTo: { url: "https://example.com" } }],
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("autoScreenshot");
      });

      it("should validate a test_v3 object with badge: true", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            badge: true,
            steps: [{ goTo: { url: "https://example.com" } }],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.badge).to.equal(true);
      });

      it("should reject a test_v3 object whose badge is not a boolean", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            badge: "yes",
            steps: [{ goTo: { url: "https://example.com" } }],
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("badge");
      });

      it("should validate a test_v3 object carrying a system-populated location", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            location: { line: 5, startIndex: 10, endIndex: 40 },
            steps: [{ goTo: { url: "https://example.com" } }],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.location).to.deep.equal({ line: 5, startIndex: 10, endIndex: 40 });
      });

      it("should accept location.file on a test_v3 and a step_v3 detected inside an included file", function () {
        const location = { line: 3, startIndex: 4, endIndex: 20, file: "/repo/docs/_setup.md" };
        const test = validate({
          schemaKey: "test_v3",
          object: { location, steps: [{ goTo: { url: "https://example.com" }, location }] },
        });
        expect(test.valid, test.errors).to.be.true;
        expect(test.object.location.file).to.equal("/repo/docs/_setup.md");
        expect(test.object.steps[0].location.file).to.equal("/repo/docs/_setup.md");
      });

      it("should reject a non-string location.file", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com" }, location: { line: 1, startIndex: 0, endIndex: 1, file: { path: "x" } } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("file");
      });

      it("should accept resolveIncludes and a custom fileType's includeStatements", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {
            resolveIncludes: false,
            fileTypes: [
              "markdown",
              { name: "rst", extensions: ["rst"], includeStatements: ["^\\.\\. include:: (\\S+)"] },
              { extends: "markdown", includeStatements: "\\{% include \"([^\"]+)\" %\\}" },
            ],
          },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.resolveIncludes).to.equal(false);
      });

      it("should default resolveIncludes to true", function () {
        const result = validate({ schemaKey: "config_v3", object: {} });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.resolveIncludes).to.equal(true);
      });

      it("should reject a non-boolean resolveIncludes and a non-string includeStatements", function () {
        const bad = validate({ schemaKey: "config_v3", object: { resolveIncludes: "yes" } });
        expect(bad.valid).to.be.false;
        expect(bad.errors).to.include("resolveIncludes");
        const badPattern = validate({
          schemaKey: "config_v3",
          object: { fileTypes: [{ extends: "markdown", includeStatements: { regex: "x" } }] },
        });
        expect(badPattern.valid).to.be.false;
      });

      it("should reject a test_v3 object whose location is not an object", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            location: "line 5",
            steps: [{ goTo: { url: "https://example.com" } }],
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("location");
      });

      it("should accept a relative forward-slash step autoScreenshotPath", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            autoScreenshotPath: "screenshots/spec/test/ctx/01-goTo-sabc.png",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject step autoScreenshotPath values that are empty, absolute, or backslashed", function () {
        for (const bad of [
          "",
          "/abs/shot.png",
          "C:\\shot.png",
          "screenshots\\spec\\01.png",
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { goTo: { url: "https://example.com" }, autoScreenshotPath: bad },
          });
          expect(result.valid, `expected invalid: ${JSON.stringify(bad)}`).to.be
            .false;
        }
      });

      // ADR 01184: a step's `autoScreenshot` was the report's path field, so
      // `false` on a step validated (coerced to "false") but never stopped the
      // capture. The key is now unknown on a step.
      it("should reject autoScreenshot on a step, in either its old path or boolean form", function () {
        for (const value of [false, true, "screenshots/a.png"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { goTo: { url: "https://example.com" }, autoScreenshot: value },
          });
          expect(result.valid, `expected invalid: ${JSON.stringify(value)}`).to.be.false;
          expect(result.errors).to.include('"additionalProperty":"autoScreenshot"');
        }
      });

      it("should validate a config_v3 object with each supported shell", function () {
        for (const shell of ["bash", "cmd", "powershell"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { shell },
          });

          expect(result.valid, `expected valid: ${shell} — ${result.errors}`).to
            .be.true;
          expect(result.object.shell).to.equal(shell);
        }
      });

      it("should default config_v3 shell to bash when unset", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {},
        });

        expect(result.valid).to.be.true;
        expect(result.object.shell).to.equal("bash");
      });

      it("should reject a config_v3 object whose shell is not a supported shell", function () {
        for (const bad of ["zsh", "sh", "", true]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { shell: bad },
          });

          expect(result.valid, `expected invalid: ${JSON.stringify(bad)}`).to.be
            .false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should validate a runShell step with each supported shell", function () {
        for (const shell of ["bash", "cmd", "powershell"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { runShell: { command: "echo hello", shell } },
          });

          expect(result.valid, `expected valid: ${shell} — ${result.errors}`).to
            .be.true;
          expect(result.object.runShell.shell).to.equal(shell);
        }
      });

      it("should not default shell on a runShell step when unset", function () {
        // No schema default at the step level — an absent value must stay
        // absent so the runtime can defer to the config-level `shell` default.
        const result = validate({
          schemaKey: "step_v3",
          object: { runShell: { command: "echo hello" } },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.runShell.shell).to.equal(undefined);
      });

      it("should validate runShell and runCode steps that name a process surface", function () {
        for (const surface of ["term", { process: "term" }]) {
          for (const object of [
            { runShell: { command: "cd app", surface } },
            { runCode: { language: "bash", code: "cd app", surface } },
          ]) {
            const result = validate({ schemaKey: "step_v3", object });
            expect(result.valid, `${JSON.stringify(object)} — ${result.errors}`).to.be.true;
            expect(Object.values(result.object)[0].surface).to.deep.equal(surface);
          }
        }
      });

      it("should reject a surface on runShell or runCode that can't name a process", function () {
        for (const surface of ["", " ", { browser: "chrome" }, { app: "notepad" }]) {
          for (const object of [
            { runShell: { command: "cd app", surface } },
            { runCode: { language: "bash", code: "cd app", surface } },
          ]) {
            const result = validate({ schemaKey: "step_v3", object });
            expect(result.valid, `expected invalid: ${JSON.stringify(object)}`).to.be.false;
          }
        }
      });

      it("should reject a surface alongside shell or background", function () {
        for (const object of [
          { runShell: { command: "cd app", surface: "term", shell: "bash" } },
          { runShell: { command: "cd app", surface: "term", background: { name: "x" } } },
          { runCode: { language: "bash", code: "cd app", surface: "term", background: { name: "x" } } },
        ]) {
          const result = validate({ schemaKey: "step_v3", object });
          expect(result.valid, `expected invalid: ${JSON.stringify(object)}`).to.be.false;
        }
      });

      it("should validate a runShell step whose stdio is a semanticMatch object (ADR 01312)", function () {
        const stdio = { semanticMatch: "Explains that a vector database stores embeddings." };
        const result = validate({
          schemaKey: "step_v3",
          object: { runShell: { command: "acme-ai ask", stdio } },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.runShell.stdio).to.deep.equal(stdio);
      });

      it("should keep a string runShell stdio as a string (ADR 01312)", function () {
        for (const stdio of ["hello", "/^hel+o$/"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { runShell: { command: "echo hello", stdio } },
          });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.runShell.stdio).to.equal(stdio);
        }
      });

      it("should reject a malformed semanticMatch stdio (ADR 01312)", function () {
        for (const stdio of [
          {},
          { semanticMatch: "" },
          { semanticMatch: ["Says hello."] },
          { semanticMatch: "Says hello.", threshold: 0.5 },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { runShell: { command: "echo hello", stdio } },
          });
          expect(result.valid, `expected invalid: ${JSON.stringify(stdio)}`).to.be.false;
        }
      });

      it("should validate httpRequest response.semanticMatch as a string or a path map (ADR 01313)", function () {
        for (const semanticMatch of [
          "Explains vector databases.",
          { answer: "Explains vector databases.", "sources[0].title": "Names a page about vector search." },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { httpRequest: { url: "https://example.com", response: { semanticMatch } } },
          });
          expect(result.valid, `${JSON.stringify(semanticMatch)} — ${result.errors}`).to.be.true;
          expect(result.object.httpRequest.response.semanticMatch).to.deep.equal(semanticMatch);
        }
      });

      it("should reject a malformed httpRequest response.semanticMatch (ADR 01313)", function () {
        for (const semanticMatch of ["", {}, { "": "x" }, { answer: "" }, { answer: ["x"] }, ["x"]]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { httpRequest: { url: "https://example.com", response: { semanticMatch } } },
          });
          expect(result.valid, `expected invalid: ${JSON.stringify(semanticMatch)}`).to.be.false;
        }
      });

      it("should validate elementText as a semanticMatch object everywhere it locates (ADR 01314)", function () {
        const meaning = { semanticMatch: "Explains vector databases." };
        for (const object of [
          { find: { selector: ".reply", elementText: meaning } },
          { click: { selector: ".reply", elementText: meaning } },
          { type: { keys: "x", selector: "input", elementText: meaning } },
          { dragAndDrop: { source: { selector: ".a", elementText: meaning }, target: { selector: ".b", elementText: meaning } } },
          { goTo: { url: "https://example.com", waitUntil: { find: { selector: ".reply", elementText: meaning } } } },
          { screenshot: { path: "a.png", crop: { selector: ".reply", elementText: meaning } } },
          { upload: { path: "a.txt", selector: "input", elementText: meaning } },
        ]) {
          const result = validate({ schemaKey: "step_v3", object });
          expect(result.valid, `${JSON.stringify(object)} — ${result.errors}`).to.be.true;
        }
        const literal = validate({ schemaKey: "step_v3", object: { find: { selector: ".reply", elementText: "Hello" } } });
        expect(literal.object.find.elementText).to.equal("Hello");
      });

      it("should reject a malformed elementText semanticMatch (ADR 01314)", function () {
        for (const elementText of [{}, { semanticMatch: "" }, { semanticMatch: "x", threshold: 1 }, { semanticMatch: ["x"] }]) {
          const result = validate({ schemaKey: "step_v3", object: { find: { selector: ".reply", elementText } } });
          expect(result.valid, `expected invalid: ${JSON.stringify(elementText)}`).to.be.false;
        }
      });

      it("should validate integrations.inference entries (ADR 01312)", function () {
        for (const inference of [
          [{ name: "local", provider: "decision" }],
          [{ name: "local", provider: "decision", models: { decision: "./models/nemotron.gguf" } }],
          [
            {
              name: "gpu-box",
              provider: "decision",
              baseUrl: "http://gpu-box:8080",
              models: { decision: "nemotron-3.5-decision-8b" },
            },
          ],
        ]) {
          const result = validate({ schemaKey: "config_v3", object: { integrations: { inference } } });
          expect(result.valid, `${JSON.stringify(inference)} — ${result.errors}`).to.be.true;
          expect(result.object.integrations.inference).to.deep.equal(inference);
        }
      });

      it("should reject malformed integrations.inference entries (ADR 01312)", function () {
        for (const inference of [
          {},
          [{ provider: "decision" }],
          [{ name: "", provider: "decision" }],
          [{ name: "k", provider: "jev" }],
          [{ name: "k" }],
          [{ name: "k", provider: "decision", baseUrl: "" }],
          [{ name: "k", provider: "decision", models: { decision: "" } }],
          [{ name: "k", provider: "decision", models: { judge: "x" } }],
          [{ name: "k", provider: "decision", apiKeyEnv: "KEY" }],
        ]) {
          const result = validate({ schemaKey: "config_v3", object: { integrations: { inference } } });
          expect(result.valid, `expected invalid: ${JSON.stringify(inference)}`).to.be.false;
        }
      });

      it("should reject a runShell step whose shell is not a supported shell", function () {
        for (const bad of ["zsh", "sh", "", 5]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { runShell: { command: "echo hello", shell: bad } },
          });

          expect(result.valid, `expected invalid: ${JSON.stringify(bad)}`).to.be
            .false;
        }
      });

      it("should validate a record step with an engine string shorthand", function () {
        for (const engine of ["browser", "ffmpeg"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", engine } },
          });
          expect(result.valid, `engine: ${engine} -> ${result.errors}`).to.be
            .true;
        }
      });

      it("should validate a record step with a detailed engine object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            record: {
              path: "out.mp4",
              engine: { name: "ffmpeg", target: "window", fps: 60 },
            },
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject a record step with an invalid engine", function () {
        for (const engine of [
          "webkit",
          { name: "vlc" },
          { name: "ffmpeg", target: "tab" },
          { name: "ffmpeg", fps: 1.5 },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", engine } },
          });
          expect(
            result.valid,
            `expected invalid engine: ${JSON.stringify(engine)}`
          ).to.be.false;
        }
      });

      it("should validate a record step targeting an app surface", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { record: { path: "out.mp4", surface: { app: "notepad" } } },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should validate a record step targeting an app surface with a window selector", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            record: {
              path: "out.mp4",
              surface: { app: "notepad", window: -1 },
            },
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject a record step with an invalid app surface", function () {
        // Note: primitive values coerce under ajv coerceTypes (7 -> "7"), so
        // the type negative uses an object, which never coerces to a string.
        for (const surface of [
          { app: "" },
          { app: {} },
          { app: "notepad", tab: 1 },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", surface } },
          });
          expect(
            result.valid,
            `expected invalid surface: ${JSON.stringify(surface)}`
          ).to.be.false;
        }
      });

      it("should not inject a default engine target during validation", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { record: { path: "out.mp4", engine: { name: "ffmpeg" } } },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.record.engine.target).to.equal(undefined);
      });

      it("should validate every record overwrite enum value including aboveVariation", function () {
        for (const overwrite of ["true", "false", "aboveVariation"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", overwrite } },
          });
          expect(result.valid, `overwrite: ${overwrite} -> ${result.errors}`).to
            .be.true;
        }
      });

      it("should reject a record step with an invalid overwrite value", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { record: { path: "out.mp4", overwrite: "sometimes" } },
        });
        expect(result.valid).to.be.false;
      });

      it("should accept a recording extension in any case", function () {
        for (const record of ["Demo.MP4", "demo.WebM", "demo.Gif", { path: "Demo.MP4" }]) {
          const result = validate({ schemaKey: "step_v3", object: { record } });
          expect(result.valid, `${JSON.stringify(record)} -> ${result.errors}`).to.be.true;
        }
      });

      it("should reject a recording extension it can't write", function () {
        for (const record of ["demo.mov", { path: "demo.MOV" }]) {
          expect(validate({ schemaKey: "step_v3", object: { record } }).valid, JSON.stringify(record)).to.be.false;
        }
      });

      it("should validate a record step with verify guards", function () {
        for (const verify of [
          {},
          { minDuration: 1 },
          { minDuration: 0.5, maxDuration: 30 },
          { resolution: true },
          { resolution: false },
          { resolution: { width: 1280, height: 720 } },
          { notBlack: true },
          {
            minDuration: 1,
            resolution: { width: 640, height: 480 },
            notBlack: true,
          },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", verify } },
          });
          expect(
            result.valid,
            `verify: ${JSON.stringify(verify)} -> ${result.errors}`
          ).to.be.true;
        }
      });

      it("should reject a record step with invalid verify guards", function () {
        // Note: primitives coerce under ajv coerceTypes, so negatives use
        // out-of-range numbers, unknown keys, incomplete objects, and arrays.
        for (const verify of [
          { minDuration: -1 },
          { maxDuration: -1 },
          { minDuration: "soon" },
          { notBlack: {} },
          { unknownGuard: true },
          { resolution: { width: 1280 } },
          { resolution: { width: 0, height: 480 } },
          [true],
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", verify } },
          });
          expect(
            result.valid,
            `expected invalid verify: ${JSON.stringify(verify)}`
          ).to.be.false;
        }
      });

      it("should validate a record step with checkpoints enabled", function () {
        for (const checkpoints of [
          true,
          false,
          {},
          { maxVariation: 0.02 },
          { directory: "baselines" },
          { maxVariation: 0.1, directory: "baselines" },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", checkpoints } },
          });
          expect(
            result.valid,
            `checkpoints: ${JSON.stringify(checkpoints)} -> ${result.errors}`
          ).to.be.true;
        }
      });

      it("should reject a record step with invalid checkpoints", function () {
        // Note: string/number primitives coerce under ajv coerceTypes (7 ->
        // "7"), so negatives use shapes that never coerce clean: out-of-range
        // numbers, unknown keys, arrays, and object-typed field values.
        for (const checkpoints of [
          { maxVariation: 2 },
          { maxVariation: -0.5 },
          { unknownField: true },
          { directory: {} },
          [true],
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { record: { path: "out.mp4", checkpoints } },
          });
          expect(
            result.valid,
            `expected invalid checkpoints: ${JSON.stringify(checkpoints)}`
          ).to.be.false;
        }
      });

      it("should validate a config_v3 object with autoRecord set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { autoRecord: true },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.autoRecord).to.equal(true);
      });

      it("should leave autoRecord unset, so the runner can treat unset as on", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {},
        });

        expect(result.valid).to.be.true;
        expect(result.object.autoRecord).to.equal(undefined);
      });

      it("should reject a config_v3 object whose autoRecord is not a boolean", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { autoRecord: "yes" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("autoRecord");
      });

      it("should validate spec_v3 and test_v3 objects with autoRecord overrides", function () {
        const result = validate({
          schemaKey: "spec_v3",
          object: {
            autoRecord: true,
            tests: [
              {
                autoRecord: false,
                steps: [{ goTo: { url: "https://example.com" } }],
              },
            ],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.autoRecord).to.equal(true);
        expect(result.object.tests[0].autoRecord).to.equal(false);
      });

      it("should not default autoRecord on specs or tests when unset", function () {
        const result = validate({
          schemaKey: "spec_v3",
          object: {
            tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }],
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.autoRecord).to.equal(undefined);
        expect(result.object.tests[0].autoRecord).to.equal(undefined);
      });

      it("should validate a record step with a name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { record: { path: "out.mp4", name: "demo" } },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.record.name).to.equal("demo");
      });

      it("should reject a record step whose name is whitespace-only", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { record: { path: "out.mp4", name: "   " } },
        });
        expect(result.valid).to.be.false;
      });

      it("should validate stopRecord as boolean, null, a name string, or a name object", function () {
        for (const stopRecord of [true, null, "demo", { name: "demo" }]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { stopRecord },
          });
          expect(
            result.valid,
            `stopRecord: ${JSON.stringify(stopRecord)} -> ${result.errors}`
          ).to.be.true;
        }
      });

      it("should reject stopRecord with an empty name or extra properties", function () {
        for (const stopRecord of [{ name: "" }, { name: "demo", extra: 1 }]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { stopRecord },
          });
          expect(
            result.valid,
            `expected invalid stopRecord: ${JSON.stringify(stopRecord)}`
          ).to.be.false;
        }
      });

      it("should validate config_v3 concurrentRunners as a positive integer, true, or auto", function () {
        // ADR 01188: `auto` means what `true` does, as on the CLI.
        for (const concurrentRunners of [1, 4, true, "auto"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { input: ".", concurrentRunners },
          });

          expect(result.valid, `concurrentRunners: ${concurrentRunners}`).to.be
            .true;
          expect(result.errors).to.equal("");
        }
      });

      it("should reject config_v3 concurrentRunners of 0, false, a fraction, or another string", function () {
        for (const concurrentRunners of [0, false, 1.5, "lots", "AUTO"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { input: ".", concurrentRunners },
          });

          expect(result.valid, `concurrentRunners: ${concurrentRunners}`).to.be
            .false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should validate config_v3 shard as `<index>/<total>`", function () {
        // ADR 01275: the schema checks the shape; index ≤ total is checked at run start.
        for (const shard of ["1/1", "2/4", "10/12"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { input: ".", shard },
          });

          expect(result.valid, `shard: ${shard}`).to.be.true;
        }
      });

      it("should reject config_v3 shard values that aren't `<index>/<total>`", function () {
        for (const shard of ["0/4", "2-4", "/4", "2/0", 2, ""]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { input: ".", shard },
          });

          expect(result.valid, `shard: ${JSON.stringify(shard)}`).to.be.false;
        }
      });

      it("should validate config_v3 changed and related (ADR 01295)", function () {
        const check = (object) => validate({ schemaKey: "config_v3", object: { input: ".", ...object } }).valid;
        for (const changed of [true, false, "origin/main", "abc123"]) {
          expect(check({ changed }), `changed: ${JSON.stringify(changed)}`).to.be.true;
        }
        for (const changed of ["", "   ", ["main"]]) {
          expect(check({ changed }), `changed: ${JSON.stringify(changed)}`).to.be.false;
        }
        // A ref named like a boolean stays a ref, and a boolean stays a boolean (ADR 01161).
        for (const changed of ["true", "false", true, false]) {
          const result = validate({ schemaKey: "config_v3", object: { input: ".", changed } });
          expect(result.object.changed, `changed: ${JSON.stringify(changed)}`).to.equal(changed);
        }
        for (const related of [true, ["src/a.ts"], ["a.md", "b.md"]]) {
          expect(check({ related }), `related: ${JSON.stringify(related)}`).to.be.true;
        }
        for (const related of [false, [], [""], ["  "], "src/a.ts"]) {
          expect(check({ related }), `related: ${JSON.stringify(related)}`).to.be.false;
        }
      });

      it("should validate a report_v3 affected object and reject a malformed one (ADR 01295)", function () {
        const counts = { pass: 0, fail: 0, warning: 0, skipped: 0 };
        const summary = { specs: counts, tests: counts, contexts: counts, steps: counts };
        const good = { base: "origin/main", mergeBase: "a".repeat(40), changedFiles: ["docs/a.md"], relatedFiles: [], all: null, specs: 1, runSpecs: 3 };
        const check = (affected) => validate({ schemaKey: "report_v3", object: { affected, summary, specs: [] } }).valid;
        expect(check(good)).to.be.true;
        expect(check({ ...good, base: null, mergeBase: null, all: "no-base" })).to.be.true;
        for (const affected of [{ ...good, all: "nope" }, { ...good, specs: -1 }, { specs: 1 }, { ...good, extra: 1 }]) {
          expect(check(affected), JSON.stringify(affected)).to.be.false;
        }
      });

      it("should validate a report_v3 shard object and reject a malformed one", function () {
        const counts = { pass: 0, fail: 0, warning: 0, skipped: 0 };
        const summary = { specs: counts, tests: counts, contexts: counts, steps: counts };
        const good = { index: 2, total: 4, specs: 7, runSpecs: 27, specKeys: [], specDigests: [], runKey: "a".repeat(64), configKey: "b".repeat(64) };
        const ok = validate({
          schemaKey: "report_v3",
          object: { shard: { ...good, specKeys: ["docs/a.md#a"], specDigests: ["b".repeat(64)] }, summary, specs: [] },
        });
        expect(ok.valid, ok.errors).to.be.true;

        for (const shard of [
          { ...good, index: 0 },
          { index: 1 },
          "2/4",
          { index: 2, total: 4, specs: 7, runSpecs: 27 },
          { ...good, runKey: "abc" },
          { ...good, configKey: "abc" },
          { ...good, specKeys: "docs/a.md#a" },
          (({ specDigests, ...rest }) => rest)(good),
        ]) {
          const bad = validate({
            schemaKey: "report_v3",
            object: { shard, summary, specs: [] },
          });
          expect(bad.valid, `shard: ${JSON.stringify(shard)}`).to.be.false;
        }
      });

      it("should validate a merged report_v3 with `shards` and per-spec `shardIndex`, and reject malformed ones", function () {
        const counts = { pass: 1, fail: 0, warning: 0, skipped: 0 };
        const summary = { specs: counts, tests: counts, contexts: counts, steps: counts };
        const spec = (shardIndex) => ({
          specId: "a",
          shardIndex,
          tests: [{ testId: "t", steps: [{ runShell: "echo ok" }] }],
        });
        const ok = validate({
          schemaKey: "report_v3",
          object: { shards: { total: 2, merged: [1, 2], runSpecs: 2 }, summary, specs: [spec(1)] },
        });
        expect(ok.valid, ok.errors).to.be.true;

        for (const shards of [{ total: 2, merged: ["x"], runSpecs: 2 }, { total: 2 }, { total: 0, merged: [], runSpecs: 0 }]) {
          const bad = validate({ schemaKey: "report_v3", object: { shards, summary, specs: [] } });
          expect(bad.valid, `shards: ${JSON.stringify(shards)}`).to.be.false;
        }
        const badIndex = validate({ schemaKey: "report_v3", object: { summary, specs: [spec(0)] } });
        expect(badIndex.valid, "shardIndex: 0").to.be.false;
      });

      it("should validate a config_v3 object with dryRun set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { dryRun: true },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.dryRun).to.equal(true);
      });

      it("should reject a config_v3 object whose dryRun is not a boolean", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { dryRun: "yes" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("dryRun");
      });

      it("should accept a config_v3 object with the deprecated `debug` field (ignored; kept so existing configs still validate)", function () {
        // `debug` is deprecated and ignored — diagnostics moved to the
        // DOC_DETECTIVE_DEBUG env var / `doc-detective debug` subcommand —
        // but old configs that still carry it must keep validating.
        for (const value of [false, true, "stepThrough"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { debug: value },
          });
          expect(result.valid, `debug: ${JSON.stringify(value)}`).to.be.true;
        }
      });

      it("should reject a config_v3 object whose deprecated `debug` value is malformed", function () {
        // The accepted envelope is boolean | "stepThrough". Use values that
        // are neither (and not AJV-coercible to boolean, so not "true"/"false"
        // or 0/1) so the deprecated field's contract can't silently widen.
        for (const value of ["yes", "stepthrough", "enabled", "on"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { debug: value },
          });
          expect(result.valid, `debug: ${JSON.stringify(value)}`).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should validate a config_v3 object with hints set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { hints: { enabled: true } },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.hints.enabled).to.equal(true);
      });

      it("should reject a config_v3 object whose hints.enabled is not a boolean", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { hints: { enabled: "yes" } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("hints");
      });

      it("should reject unknown properties on the hints object", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { hints: { enabled: true, bogusKey: 1 } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should validate a config_v3 object with autoUpdate set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { autoUpdate: false },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.autoUpdate).to.equal(false);
      });

      it("should default autoUpdate to true when omitted", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {},
        });

        expect(result.valid).to.be.true;
        expect(result.object.autoUpdate).to.equal(true);
      });

      it("should reject a config_v3 object whose autoUpdate is not a boolean", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { autoUpdate: "no" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("autoUpdate");
      });

      it("should validate a config_v3 object with outputDir set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { outputDir: "artifacts" },
        });
        expect(result.valid, result.errors).to.equal(true);
        expect(result.object.outputDir).to.equal("artifacts");
      });

      it("should reject a config_v3 object whose outputDir is not a string", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { outputDir: {} },
        });
        expect(result.valid).to.equal(false);
      });

      it("should validate a config_v3 object with exitOnFail set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { exitOnFail: true },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.exitOnFail).to.equal(true);
      });

      it("should default exitOnFail to true when omitted", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {},
        });

        expect(result.valid).to.be.true;
        expect(result.object.exitOnFail).to.equal(true);
      });

      it("should reject a config_v3 object whose exitOnFail is not a boolean", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { exitOnFail: "yes" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("exitOnFail");
      });

      it("should validate a config_v3 object with retries set (including 0)", function () {
        for (const retries of [0, 1, 3]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { retries },
          });
          expect(result.valid, `retries: ${retries}`).to.be.true;
          expect(result.object.retries).to.equal(retries);
        }
      });

      it("should default retries to 1 when omitted", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {},
        });

        expect(result.valid).to.be.true;
        expect(result.object.retries).to.equal(1);
      });

      it("should reject a config_v3 object whose retries is negative or non-integer", function () {
        for (const retries of [-1, 11, 1.5, "two"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { retries },
          });
          expect(result.valid, `retries: ${retries}`).to.be.false;
          expect(result.errors).to.include("retries");
        }
      });

      it("should validate a config_v3 object with cacheDir set", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { cacheDir: "/tmp/dd-cache" },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.cacheDir).to.equal("/tmp/dd-cache");
      });

      it("should reject a config_v3 object whose cacheDir is not a string", function () {
        // AJV's coerceTypes converts scalars to strings, so use an object —
        // it can't be coerced and forces a true type-mismatch failure.
        const result = validate({
          schemaKey: "config_v3",
          object: { cacheDir: { not: "a string" } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("cacheDir");
      });

      it("should reject a config_v3 object whose cacheDir is an empty string", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { cacheDir: "" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("cacheDir");
      });

      it("should reject a config_v3 object whose cacheDir is whitespace-only", function () {
        // minLength alone accepts whitespace-only strings like "   ";
        // the schema pairs it with a non-whitespace `pattern` so a
        // config file / env var carrying a typo can't pass validation
        // and then silently fail at runtime.
        const result = validate({
          schemaKey: "config_v3",
          object: { cacheDir: "   " },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("cacheDir");
      });

      it("should validate a config_v3 object with each browserFallback mode", function () {
        for (const browserFallback of ["auto", "explicit", "off"]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { browserFallback },
          });

          expect(result.valid, `browserFallback: ${browserFallback}`).to.be.true;
          expect(result.errors).to.equal("");
          expect(result.object.browserFallback).to.equal(browserFallback);
        }
      });

      // ADR 01223: page emulation keys on the context `browser` object.
      describe("browser page emulation", function () {
        const ctx = (browser) => ({
          platforms: "linux",
          browsers: { name: "chrome", ...browser },
        });

        it("accepts every emulation key at once", function () {
          const result = validate({
            schemaKey: "context_v3",
            object: ctx({
              colorScheme: "dark",
              locale: "de-DE",
              timezone: "Europe/Berlin",
              deviceScaleFactor: 2,
              reducedMotion: "reduce",
              clock: "2026-12-03T09:00:00Z",
            }),
          });
          expect(result.valid, result.errors).to.be.true;
        });

        for (const [key, value] of [
          ["colorScheme", "light"],
          ["locale", "en"],
          ["locale", "zh-Hant-TW"],
          ["timezone", "UTC"],
          ["timezone", "America/Argentina/Buenos_Aires"],
          ["deviceScaleFactor", 0.5],
          ["deviceScaleFactor", 4],
          ["reducedMotion", "no-preference"],
          ["clock", "2026-12-03T09:00:00.000+01:00"],
        ]) {
          it(`accepts ${key}: ${JSON.stringify(value)}`, function () {
            const result = validate({
              schemaKey: "context_v3",
              object: ctx({ [key]: value }),
            });
            expect(result.valid, result.errors).to.be.true;
            // The validated object keeps the value as written, with its
            // type: a numeric `deviceScaleFactor`, an offset `clock`.
            expect(result.object.browsers[key]).to.deep.equal(value);
          });
        }

        it("keeps every value when validating with defaults", function () {
          const browser = {
            colorScheme: "dark",
            locale: "de-DE",
            timezone: "Europe/Berlin",
            deviceScaleFactor: 1.5,
            reducedMotion: "reduce",
            clock: "2026-12-03T09:00:00.000+01:00",
          };
          const result = validate({
            schemaKey: "context_v3",
            object: ctx(browser),
            addDefaults: true,
          });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.browsers).to.include(browser);
          expect(result.object.browsers.deviceScaleFactor).to.be.a("number");
        });

        for (const [key, value] of [
          ["colorScheme", "sepia"],
          ["locale", "de_DE"],
          ["locale", ""],
          ["timezone", "Europe Berlin"],
          ["timezone", ""],
          ["deviceScaleFactor", 0.4],
          ["deviceScaleFactor", 5],
          ["reducedMotion", "none"],
          ["clock", "tomorrow"],
          ["clock", "2026-12-03"],
        ]) {
          it(`rejects ${key}: ${JSON.stringify(value)}`, function () {
            const result = validate({
              schemaKey: "context_v3",
              object: ctx({ [key]: value }),
            });
            expect(result.valid).to.be.false;
            expect(result.errors).to.include(key);
          });
        }
      });

      it("should default browserFallback to 'auto' when addDefaults=true", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { input: "." },
          addDefaults: true,
        });

        expect(result.valid).to.be.true;
        expect(result.object.browserFallback).to.equal("auto");
      });

      it("should reject a config_v3 object whose browserFallback is not a known mode", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { browserFallback: "sometimes" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("browserFallback");
      });

      it("should validate a config_v3 object with each overwriteScreenshots mode, and leave it unset by default", function () {
        for (const overwriteScreenshots of ["true", "false", "aboveVariation"]) {
          const result = validate({ schemaKey: "config_v3", object: { overwriteScreenshots } });
          expect(result.valid, `overwriteScreenshots: ${overwriteScreenshots}`).to.be.true;
          expect(result.object.overwriteScreenshots).to.equal(overwriteScreenshots);
        }
        const defaults = validate({ schemaKey: "config_v3", object: { input: "." }, addDefaults: true });
        expect(defaults.object.overwriteScreenshots).to.equal(undefined);
      });

      it("should reject a config_v3 object whose overwriteScreenshots is not a known mode", function () {
        for (const overwriteScreenshots of ["maybe", "always"]) {
          const result = validate({ schemaKey: "config_v3", object: { overwriteScreenshots } });
          expect(result.valid, `overwriteScreenshots: ${overwriteScreenshots}`).to.be.false;
          expect(result.errors).to.include("overwriteScreenshots");
        }
      });

      it("should add default values when addDefaults=true", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com" } },
          addDefaults: true,
        });

        expect(result.valid).to.be.true;
        // Returns the validated object (with any schema coercions applied)
        expect(result.object.goTo.url).to.equal("https://example.com");
      });

      it("should return original object when addDefaults=false", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com" } },
          addDefaults: false,
        });

        expect(result.valid).to.be.true;
        // The returned object should be the original without validation mutations
        expect(result.object.goTo.url).to.equal("https://example.com");
      });
    });

    describe("runCode language", function () {
      const builtIns = [
        "python", "py", "bash", "javascript", "js", "typescript", "ts", "go", "java",
        "csharp", "cs", "ruby", "rb", "php", "rust", "rs", "powershell", "pwsh",
        "kotlin", "kt", "c", "cpp", "c++",
      ];
      // A codeLanguages key: any name matching the pattern.
      for (const language of [...builtIns, "lua", "Python", "f#", "objective-c", "x.y_z"]) {
        it(`accepts ${language}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: { runCode: { language, code: "x" } },
          });
          expect(result.valid, result.errors).to.be.true;
          // Kept as written, so reports show what the author wrote.
          expect(result.object.runCode.language).to.equal(language);
        });
      }

      for (const language of ["", "1c", "-x", "py thon", "a/b", "$lang"]) {
        it(`rejects ${language}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: { runCode: { language, code: "x" } },
          });
          expect(result.valid).to.be.false;
        });
      }
    });

    describe("runBrowserScript step", function () {
      it("should validate the simple string form", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { runBrowserScript: "return document.title;" },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        // The effective step expands the shorthand (ADR 01167).
        expect(result.object.runBrowserScript.script).to.equal(
          "return document.title;"
        );
      });

      it("should validate the detailed object form with all fields", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runBrowserScript: {
              script: "return arguments[0] + arguments[1];",
              args: ["foo", "bar"],
              output: "foobar",
              path: "result.json",
              directory: "output",
              maxVariation: 0.1,
              overwrite: "aboveVariation",
              timeout: 5000,
            },
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.runBrowserScript.script).to.equal(
          "return arguments[0] + arguments[1];"
        );
        expect(result.object.runBrowserScript.args).to.deep.equal([
          "foo",
          "bar",
        ]);
      });

      it("should accept non-string args (numbers, booleans)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runBrowserScript: {
              script: "return arguments[0];",
              args: [42, true, "x", null],
            },
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.runBrowserScript.args).to.deep.equal([
          42,
          true,
          "x",
          null,
        ]);
      });

      it("should reject the object form when script is missing", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { runBrowserScript: { args: ["foo"] } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors.length).to.be.greaterThan(0);
      });

      it("should reject maxVariation outside the 0-1 range", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runBrowserScript: { script: "return 1;", maxVariation: 2 },
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors.length).to.be.greaterThan(0);
      });

      it("should reject unknown properties on the object form", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runBrowserScript: { script: "return 1;", bogus: true },
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors.length).to.be.greaterThan(0);
      });

      it("should reject a non-positive timeout", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runBrowserScript: { script: "return 1;", timeout: 0 },
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors.length).to.be.greaterThan(0);
      });
    });

    // ADR 01225: mockRequest answers matching browser requests with a fixed response.
    describe("mockRequest step", function () {
      const check = (mockRequest) => validate({ schemaKey: "step_v3", object: { mockRequest } });

      it("accepts a url with a JSON body", function () {
        const result = check({ url: "**/api/invoices*", response: { body: { next: "2026-12-03" } } });
        expect(result.valid, result.errors).to.be.true;
      });

      it("accepts a string body, a method, a status code, and headers", function () {
        const result = check({
          url: "https://api.example.com/user",
          method: "GET",
          response: { statusCode: 404, headers: { "content-type": "text/plain" }, body: "gone" },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("accepts a bodyPath and a url with no response", function () {
        expect(check({ url: "**/user", response: { bodyPath: "fixtures/user.json" } }).valid).to.be.true;
        expect(check({ url: "**/ping" }).valid).to.be.true;
      });

      it("adds no statusCode default; the runner applies 200", function () {
        const result = check({ url: "**/ping", response: { body: "ok" } });
        expect(result.object.mockRequest.response).to.not.have.property("statusCode");
      });

      it("rejects a missing url", function () {
        expect(check({ response: { body: "x" } }).valid).to.be.false;
      });

      it("rejects an unknown method", function () {
        expect(check({ url: "**/x", method: "FETCH" }).valid).to.be.false;
      });

      it("rejects a status code out of range", function () {
        expect(check({ url: "**/x", response: { statusCode: 99 } }).valid).to.be.false;
        expect(check({ url: "**/x", response: { statusCode: 600 } }).valid).to.be.false;
      });

      it("rejects unknown keys", function () {
        const top = check({ url: "**/x", bogus: true });
        expect(top.valid).to.be.false;
        expect(top.errors).to.include("/mockRequest must NOT have additional properties");
        const inResponse = check({ url: "**/x", response: { bogus: true } });
        expect(inResponse.valid).to.be.false;
        expect(inResponse.errors).to.include("/mockRequest/response must NOT have additional properties");
      });

      it("rejects setting both body and bodyPath", function () {
        const result = check({ url: "**/x", response: { body: "a", bodyPath: "a.json" } });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("set `body` or `bodyPath`, not both.");
      });

      // ADR 01242: answer in sequence, or replay a HAR file.
      it("accepts a responses sequence", function () {
        const result = check({ url: "**/jobs/1", responses: [{ body: { status: "running" } }, { statusCode: 404, bodyPath: "done.json" }] });
        expect(result.valid, result.errors).to.be.true;
      });

      it("accepts a harPath with or without a url filter and a method", function () {
        expect(check({ harPath: "app.har" }).valid).to.be.true;
        expect(check({ harPath: "app.har", url: "**/api/**", method: "GET" }).valid).to.be.true;
      });

      it("rejects an empty responses list and a bad entry", function () {
        expect(check({ url: "**/x", responses: [] }).valid).to.be.false;
        expect(check({ url: "**/x", responses: [{ body: "a", bodyPath: "a.json" }] }).valid).to.be.false;
      });

      it("rejects more than one of response, responses, and harPath", function () {
        for (const mock of [
          { url: "**/x", response: {}, responses: [{}] },
          { url: "**/x", response: {}, harPath: "a.har" },
          { url: "**/x", responses: [{}], harPath: "a.har" },
        ]) {
          const result = check(mock);
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("set one of `response`, `responses`, or `harPath`.");
        }
      });

      it("rejects a step with neither url nor harPath", function () {
        const result = check({ responses: [{ body: "x" }] });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("set `url` or `harPath`.");
      });
    });

    // ADR 01231: checkFile waits for a finished file or download.
    describe("checkFile step", function () {
      const check = (checkFile) => validate({ schemaKey: "step_v3", object: { checkFile } });

      it("normalizes the string shorthand to path, with the 30000 ms timeout", function () {
        const result = check("out/report.txt");
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.checkFile).to.deep.equal({ path: "out/report.txt", timeout: 30000 });
      });

      it("accepts path with content, and download with content and timeout", function () {
        expect(check({ path: "out/*.log", content: "/build \\d+ passed/" }).valid).to.be.true;
        const result = check({ download: "invoice-*.pdf", content: "Invoice", timeout: 60000 });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.checkFile.timeout).to.equal(60000);
      });

      it("rejects both path and download, and neither", function () {
        const both = check({ path: "a.txt", download: "*.csv" });
        expect(both.valid).to.be.false;
        expect(both.errors).to.include("set `path` or `download`, not both.");
        expect(check({ content: "x" }).valid).to.be.false;
      });

      it("rejects empty strings, a zero timeout, and unknown keys", function () {
        expect(check("").valid).to.be.false;
        expect(check({ path: "" }).valid).to.be.false;
        expect(check({ download: "" }).valid).to.be.false;
        expect(check({ path: "a", timeout: 0 }).valid).to.be.false;
        expect(check({ path: "a", bogus: true }).valid).to.be.false;
      });
    });

    describe("runOn matrix (ADR 01240)", function () {
      const check = (context) => validate({ schemaKey: "context_v3", object: context });

      it("accepts scalar and object values, and references in emulation fields", function () {
        const result = check({
          browsers: {
            name: "chrome",
            colorScheme: "$$matrix.variant.theme",
            deviceScaleFactor: "$$matrix.variant.dpr",
            locale: "$$matrix.locale",
            timezone: "$$matrix.tz",
            reducedMotion: "$$matrix.motion",
            clock: "$$matrix.clock",
          },
          matrix: {
            locale: ["en-US", "de-DE"],
            n: [1, 2],
            flag: [true, false],
            variant: [{ theme: "light", dpr: 1 }, { theme: "dark", dpr: 2 }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      for (const [name, matrix] of [
        ["an empty array", { a: [] }],
        ["duplicate items", { a: ["x", "x"] }],
        ["mixed scalars and objects", { a: ["x", { b: 1 }] }],
        ["a nested array", { a: [["x"]] }],
        ["an object with a non-scalar leaf", { a: [{ b: [1] }] }],
        ["a key with a dot", { "a.b": ["x"] }],
      ]) {
        it(`rejects ${name}`, function () {
          expect(check({ matrix }).valid).to.be.false;
        });
      }

      it("accepts values from a file (ADR 01241)", function () {
        expect(check({ matrix: { page: { file: "pages.json" }, url: { file: "sitemap.xml" } } }).valid).to.be.true;
      });

      it("rejects a file object with another key, or an empty path (ADR 01241)", function () {
        expect(check({ matrix: { page: { file: "pages.json", url: "x" } } }).valid).to.be.false;
        expect(check({ matrix: { page: { file: "" } } }).valid).to.be.false;
      });

      it("accepts a goTo URL that starts with a matrix reference (ADR 01241)", function () {
        for (const goTo of ["$$matrix.url", { url: "$$matrix.url" }]) {
          const result = validate({ schemaKey: "step_v3", object: { goTo } });
          expect(result.valid, result.errors).to.be.true;
        }
        expect(validate({ schemaKey: "step_v3", object: { goTo: "$$matrix" } }).valid).to.be.false;
      });

      it("still rejects a bad emulation value that isn't a reference", function () {
        expect(check({ browsers: { name: "chrome", colorScheme: "$$matrix" } }).valid).to.be.false;
      });

      it("accepts a resolved context's combination in a test", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            steps: [{ goTo: "https://example.com" }],
            contexts: [{ contextId: "default~a=1", matrix: { a: 1, v: { t: "x" } }, steps: [] }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });
    });

    describe("file:// URLs (ADR 01286)", function () {
      const step = (object) => validate({ schemaKey: "step_v3", object });

      for (const url of ["file:///C:/docs/page.html", "file:///home/me/page.html", "file://server/share/page.html"]) {
        it(`goTo accepts ${url} as a string and as the object's url`, function () {
          expect(step({ goTo: url }).valid, step({ goTo: url }).errors).to.be.true;
          const result = step({ goTo: { url, params: { lang: "en" } } });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.goTo.url).to.equal(url);
        });
      }

      it("checkLink and httpRequest refuse a file:// URL", function () {
        const url = "file:///C:/docs/page.html";
        expect(step({ checkLink: url }).valid).to.be.false;
        expect(step({ checkLink: { url } }).valid).to.be.false;
        expect(step({ httpRequest: url }).valid).to.be.false;
        expect(step({ httpRequest: { url } }).valid).to.be.false;
      });

      for (const url of ["file:docs/page.html", "file:/docs/page.html", "//example.com", "example.com"]) {
        it(`goTo refuses ${url}`, function () {
          expect(step({ goTo: url }).valid).to.be.false;
          expect(step({ goTo: { url } }).valid).to.be.false;
        });
      }
    });

    describe("checkLink timeout", function () {
      it("should accept a positive integer timeout", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { checkLink: { url: "https://example.com", timeout: 5000 } },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.checkLink.timeout).to.equal(5000);
      });

      it("should reject a non-positive timeout", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { checkLink: { url: "https://example.com", timeout: 0 } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.include("must be >= 1");
      });

      it("should document a 10000 ms default", function () {
        const timeout =
          schemas.checkLink_v3.components.schemas.object.properties.timeout;
        expect(timeout.default).to.equal(10000);
        expect(timeout.minimum).to.equal(1);
      });
    });

    describe("swipe step", function () {
      it("should validate the simple direction string form", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { swipe: "left" },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        // The effective step expands the shorthand (ADR 01175).
        expect(result.object.swipe).to.deep.equal({ direction: "left", distance: 0.5, duration: 500 });
      });

      it("should validate the directional object form with distance, duration, and an app surface", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            swipe: {
              direction: "up",
              distance: 0.8,
              duration: 300,
              surface: { app: "myapp" },
            },
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.swipe.direction).to.equal("up");
        expect(result.object.swipe.distance).to.equal(0.8);
      });

      it("should validate the point-to-point form with pixel coordinates", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            swipe: {
              from: { x: 200, y: 600 },
              to: { x: 200, y: 200 },
              duration: 250,
            },
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.swipe.from).to.deep.equal({ x: 200, y: 600 });
        expect(result.object.swipe.to).to.deep.equal({ x: 200, y: 200 });
      });

      it("should reject an unknown direction", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { swipe: "diagonal" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors.length).to.be.greaterThan(0);
      });

      it("should reject a distance outside the (0, 1] range", function () {
        for (const distance of [0, 1.5]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { swipe: { direction: "up", distance } },
          });

          expect(result.valid, `distance ${distance}`).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should reject from without to", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { swipe: { from: { x: 200, y: 600 } } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a point missing a coordinate", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { swipe: { from: { x: 200 }, to: { x: 200, y: 200 } } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject mixing direction with point-to-point coordinates", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            swipe: {
              direction: "up",
              from: { x: 200, y: 600 },
              to: { x: 200, y: 200 },
            },
          },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject negative and non-integer pixel coordinates", function () {
        for (const from of [
          { x: -5, y: 600 },
          { x: 200.5, y: 600 },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { swipe: { from, to: { x: 200, y: 200 } } },
          });

          expect(result.valid, JSON.stringify(from)).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should reject a non-positive duration", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { swipe: { direction: "up", duration: 0 } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a process surface (swipe has no screen to act on)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { swipe: { direction: "up", surface: { process: "node" } } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    describe("click duration (long-press)", function () {
      it("should validate a click with a duration", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { click: { elementText: "Message", duration: 800 } },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.click.duration).to.equal(800);
      });

      it("should validate a find with a duration-only click sub-effect", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            find: { elementText: "Message", click: { duration: 800 } },
          },
        });

        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.find.click.duration).to.equal(800);
      });

      it("should reject a non-positive click duration", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { click: { elementText: "Message", duration: 0 } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a non-integer click duration", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { click: { elementText: "Message", duration: 1.5 } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    // The screenshot `path` pattern gates every screenshot step, including the
    // ones doc-detective synthesizes internally with ABSOLUTE paths derived
    // from the user's project location (captureAutoScreenshot in
    // src/core/tests.ts, and recording checkpoints in
    // src/core/tests/recordingCheckpoints.ts). The Windows branch accepts any
    // absolute path, so the POSIX branch must be equally permissive — a mac or
    // Linux project under "/Users/jane doe/..." must not be second-class.
    describe("screenshot path pattern", function () {
      const validPath = (path) =>
        validate({ schemaKey: "step_v3", object: { screenshot: { path } } })
          .valid;

      it("accepts absolute POSIX paths containing characters real projects use", function () {
        for (const path of [
          "/Users/jane doe/docs/shot.png",
          "/home/u/docs (v2)/shot.png",
          "/home/u/~backup/shot.png",
          "/home/u/café/shot.png",
          "/home/u/a'b/shot.png",
          "/home/u/shot.PNG",
        ]) {
          expect(validPath(path), `expected valid: ${path}`).to.be.true;
        }
      });

      it("keeps accepting the forms it already did", function () {
        for (const path of [
          "shot.png",
          "screenshots/spec/01.png",
          "/home/user/shot.png",
          "C:\\Users\\jane doe\\docs (v2)\\shot.png",
          "https://example.com/a.png",
          "https://example.com/a.png?sig=1",
          "$MY_VAR",
        ]) {
          expect(validPath(path), `expected valid: ${path}`).to.be.true;
        }
      });

      it("still requires a .png/.PNG target", function () {
        for (const path of [
          "/Users/jane doe/docs/shot.jpg",
          "/Users/jane doe/docs/shot.png.exe",
          "/Users/jane doe/docs/shot",
          "shot.gif",
        ]) {
          expect(validPath(path), `expected invalid: ${path}`).to.be.false;
        }
      });
    });

    // ADR 01174: one URL pattern and one request-header shape.
    describe("URLs, request headers, and status codes", function () {
      const step = (object) => validate({ schemaKey: "step_v3", object });

      it("accepts the same three URL forms on goTo, checkLink, and httpRequest", function () {
        for (const url of ["https://example.com", "http://localhost:8092/x", "/docs", "$BASE", "$BASE/x"]) {
          for (const object of [
            { goTo: url },
            { goTo: { url } },
            { checkLink: url },
            { checkLink: { url } },
            { httpRequest: url },
            { httpRequest: { url } },
          ]) {
            const result = step(object);
            expect(result.valid, `expected valid: ${JSON.stringify(object)}: ${result.errors}`).to.be.true;
          }
        }
      });

      it("rejects a URL that only contains a variable, or a protocol-relative one", function () {
        for (const url of ["foo $X", "example.com", "docs/x", "ftp://example.com", "//example.com"]) {
          for (const object of [{ goTo: url }, { checkLink: { url } }, { httpRequest: url }, { httpRequest: { url } }]) {
            const result = step(object);
            expect(result.valid, `expected invalid: ${JSON.stringify(object)}`).to.be.false;
            // goTo's pattern also takes file:// (ADR 01286).
            const pattern = object.goTo ? "^(https?://|file://|/(?!/)" : "^(https?://|/(?!/)";
            expect(result.errors).to.include(`must match pattern "${pattern}|\\$[A-Za-z0-9_]+|\\$\\$(matrix|with)\\.[A-Za-z0-9_]+)"`);
          }
        }
      });

      it("accepts request headers as an object of strings or as lines of text", function () {
        for (const headers of [{ "X-Key": "abc" }, "X-Key: abc\nAuthorization: Bearer x"]) {
          for (const object of [
            { checkLink: { url: "https://x.com", headers } },
            { httpRequest: { url: "https://x.com", request: { headers } } },
            { httpRequest: { openApi: { operationId: "getUsers", headers } } },
          ]) {
            const result = step(object);
            expect(result.valid, `expected valid: ${JSON.stringify(object)}: ${result.errors}`).to.be.true;
          }
          const openApi = validate({ schemaKey: "openApi_v3", object: { descriptionPath: "x.yaml", headers } });
          expect(openApi.valid, openApi.errors).to.be.true;
        }
      });

      it("rejects a request header whose value is an object", function () {
        for (const object of [
          { checkLink: { url: "https://x.com", headers: { a: {} } } },
          { httpRequest: { url: "https://x.com", request: { headers: { a: {} } } } },
          { httpRequest: { openApi: { operationId: "getUsers", headers: { a: {} } } } },
        ]) {
          expect(step(object).valid, `expected invalid: ${JSON.stringify(object)}`).to.be.false;
        }
      });

      // ADR 01171: a timeout is at least 1 ms, because 0 meant "no limit" to one
      // action and "time out at once" to another.
      it("rejects a goTo or httpRequest timeout below 1 ms", function () {
        for (const timeout of [0, -1]) {
          for (const object of [
            { goTo: { url: "https://x.com", timeout } },
            { httpRequest: { url: "https://x.com", timeout } },
          ]) {
            const result = step(object);
            expect(result.valid, `expected invalid: ${JSON.stringify(object)}`).to.be.false;
            expect(result.errors).to.include("must be >= 1");
          }
        }
        expect(step({ goTo: { url: "https://x.com", timeout: 1 } }).valid).to.be.true;
        expect(step({ httpRequest: { url: "https://x.com", timeout: 1 } }).valid).to.be.true;
      });

      it("accepts a single status code or a list on checkLink and httpRequest", function () {
        for (const statusCodes of [200, [200, 404], "200"]) {
          for (const object of [
            { checkLink: { url: "https://x.com", statusCodes } },
            { httpRequest: { url: "https://x.com", statusCodes } },
          ]) {
            const result = step(object);
            expect(result.valid, `expected valid: ${JSON.stringify(object)}: ${result.errors}`).to.be.true;
          }
        }
      });
    });

    // ADR 01174: every cookie string the schema accepts expands to a valid
    // { name, path } or { name, variable }.
    describe("cookie string shorthand", function () {
      for (const action of ["saveCookie", "loadCookie"]) {
        it(`${action} accepts cookie names and .txt paths`, function () {
          for (const value of ["session", "__Secure-next-auth.session-token", "1P_JAR", "session.txt", "./dir/a.b.txt", "..txt"]) {
            const result = validate({ schemaKey: "step_v3", object: { [action]: value } });
            expect(result.valid, `expected valid: ${value}: ${result.errors}`).to.be.true;
          }
        });

        it(`${action} rejects an empty path or directory`, function () {
          for (const value of [
            { name: "s", path: "" },
            { name: "s", path: "  " },
            { name: "s", path: "c.txt", directory: "" },
            { name: "s", path: "c.txt", directory: " " },
          ]) {
            const result = validate({ schemaKey: "step_v3", object: { [action]: value } });
            expect(result.valid, `expected invalid: ${JSON.stringify(value)}`).to.be.false;
          }
        });

        it(`${action} rejects a string with no valid object form`, function () {
          for (const value of ["dir/session", ".txt", "dir/.txt", "session/"]) {
            const result = validate({ schemaKey: "step_v3", object: { [action]: value } });
            expect(result.valid, `expected invalid: ${value}`).to.be.false;
          }
        });
      }
    });

    describe("saveState and loadState", function () {
      for (const action of ["saveState", "loadState"]) {
        it(`${action} accepts a .json path string and the object form`, function () {
          for (const value of [
            "auth.json",
            "../.auth/auth.json",
            { path: "auth.json" },
            { path: "auth.json", directory: "../.auth" },
          ]) {
            const result = validate({ schemaKey: "step_v3", object: { [action]: value } });
            expect(result.valid, `expected valid: ${JSON.stringify(value)}: ${result.errors}`).to.be.true;
          }
        });

        it(`${action} rejects a path that isn't .json, an empty directory, and unknown keys`, function () {
          for (const value of [
            "auth.txt",
            ".json",
            "",
            { path: "auth.txt" },
            { directory: "x" },
            { path: "auth.json", directory: "" },
            { path: "auth.json", name: "x" },
          ]) {
            const result = validate({ schemaKey: "step_v3", object: { [action]: value } });
            expect(result.valid, `expected invalid: ${JSON.stringify(value)}`).to.be.false;
          }
        });
      }

      it("saveState expands the string form and defaults overwrite to false", function () {
        const result = validate({ schemaKey: "step_v3", object: { saveState: "auth.json" } });
        expect(result.object.saveState).to.deep.equal({ path: "auth.json", overwrite: false });
      });

      it("saveState accepts overwrite, and loadState rejects it", function () {
        expect(validate({ schemaKey: "step_v3", object: { saveState: { path: "a.json", overwrite: true } } }).valid).to.be.true;
        expect(validate({ schemaKey: "step_v3", object: { loadState: { path: "a.json", overwrite: true } } }).valid).to.be.false;
      });

      it("loadState expands the string form", function () {
        const result = validate({ schemaKey: "step_v3", object: { loadState: "auth.json" } });
        expect(result.object.loadState).to.deep.equal({ path: "auth.json" });
      });
    });

    // ADR 01254.
    describe("upload", function () {
      it("accepts one path or a list, with any element-finding field", function () {
        for (const value of [
          { selector: "#avatar", path: "a.png" },
          { selector: "#avatar", path: ["a.png", "b.png"] },
          { elementText: "Choose files", path: "a.png", timeout: 0 },
          { elementId: "avatar", path: "a.png" },
          { elementTestId: "avatar", path: "a.png" },
          { elementClass: ["file"], path: "a.png" },
          { elementAttribute: { accept: "image/*" }, path: "a.png" },
          { elementAria: "Avatar", path: "a.png" },
          { selector: "#avatar", path: "a.png", surface: { browser: "chrome", tab: "profile" } },
        ]) {
          const result = validate({ schemaKey: "step_v3", object: { upload: value } });
          expect(result.valid, `expected valid: ${JSON.stringify(value)}: ${result.errors}`).to.be.true;
        }
      });

      it("rejects shorthand, a missing or empty path, no element field, and unknown keys", function () {
        for (const value of [
          "a.png",
          { selector: "#avatar" },
          { selector: "#avatar", path: "" },
          { selector: "#avatar", path: " " },
          { selector: "#avatar", path: [] },
          { selector: "#avatar", path: ["a.png", ""] },
          { path: "a.png" },
          { selector: "#avatar", path: "a.png", timeout: -1 },
          { elementImage: "icon.png", path: "a.png" },
          { selector: "#avatar", path: "a.png", directory: "files" },
        ]) {
          const result = validate({ schemaKey: "step_v3", object: { upload: value } });
          expect(result.valid, `expected invalid: ${JSON.stringify(value)}`).to.be.false;
        }
      });

      it("fills timeout, and lists elementClass as find does", function () {
        const result = validate({ schemaKey: "step_v3", object: { upload: { elementClass: "file", path: "a.png" } } });
        expect(result.object.upload).to.deep.equal({ elementClass: ["file"], path: "a.png", timeout: 5000 });
      });
    });

    // ADR 01267.
    describe("includeSteps", function () {
      it("accepts a path, or an object with testId and with, beside if, unsafe, and description", function () {
        for (const step of [
          { includeSteps: "shared/sign-in.spec.yaml" },
          { includeSteps: { path: "shared/sign-in.spec.json" } },
          { includeSteps: { path: "auth.spec.yml", testId: "sign-in" } },
          { includeSteps: { path: "a.spec.yaml", with: { user: "admin", waitMs: 500, headless: true } } },
          { includeSteps: "a.spec.yaml", if: "$$platform == 'linux'", unsafe: true, description: "Sign in." },
          { includeSteps: "a.spec.yaml", if: ["$$platform != 'windows'"] },
        ]) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, `expected valid: ${JSON.stringify(step)}: ${result.errors}`).to.be.true;
        }
      });

      it("rejects other file types, URLs, empty values, unknown keys, and nested with values", function () {
        for (const value of [
          "",
          " ",
          "setup.md",
          "https://example.com/a.spec.json",
          {},
          { path: "a.spec.json", testId: "" },
          { path: "a.spec.json", other: 1 },
          { path: "a.spec.json", with: { "bad-key": "x" } },
          { path: "a.spec.json", with: { user: { name: "x" } } },
          { path: "a.spec.json", with: { users: ["x"] } },
        ]) {
          const result = validate({ schemaKey: "step_v3", object: { includeSteps: value } });
          expect(result.valid, `expected invalid: ${JSON.stringify(value)}`).to.be.false;
        }
      });

      it("rejects step keys that need a single result", function () {
        for (const key of ["stepId", "variables", "assertions", "onPass", "onFail", "onWarning", "onSkip"]) {
          const value = key === "stepId" || key === "assertions" ? "x" : key === "variables" ? { A: "1" } : [{ continue: true }];
          const result = validate({ schemaKey: "step_v3", object: { includeSteps: "a.spec.json", [key]: value } });
          expect(result.valid, `expected invalid with ${key}`).to.be.false;
        }
      });

      it("rejects a second action beside includeSteps, with or without a forbidden key", function () {
        for (const extra of [{}, { stepId: "x" }]) {
          const result = validate({ schemaKey: "step_v3", object: { includeSteps: "a.spec.json", wait: 1, ...extra } });
          expect(result.valid, JSON.stringify(extra)).to.be.false;
        }
      });

      it("still allows stepId on every other action", function () {
        const result = validate({ schemaKey: "step_v3", object: { wait: 1, stepId: "x", onFail: [{ continue: true }] } });
        expect(result.valid, result.errors).to.be.true;
      });

      it("lets a goTo URL start with a $$with reference", function () {
        const result = validate({ schemaKey: "step_v3", object: { goTo: "$$with.baseUrl/login" } });
        expect(result.valid, result.errors).to.be.true;
      });
    });

    describe("annotations", function () {
      const TYPES = ["outline", "arrow", "badge", "callout", "blur", "text"];

      it("should validate an annotation_v3 object for each type with a string target", function () {
        for (const type of TYPES) {
          const result = validate({
            schemaKey: "annotation_v3",
            object: { [type]: "#submit-button" },
          });

          expect(result.valid, `expected valid: ${type} — ${result.errors}`).to
            .be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate an annotation_v3 object with a find-criteria target", function () {
        const result = validate({
          schemaKey: "annotation_v3",
          object: {
            outline: {
              elementClass: ["form-field", "/^billing-/"],
              elementAttribute: { "data-state": "invalid" },
            },
          },
        });

        expect(result.valid, result.errors).to.be.true;
      });

      it("should validate an annotation_v3 target with a timeout", function () {
        // Annotation targets resolve through the same findElement as `find`,
        // so they take the same `timeout`. Without it every target polls for a
        // hardcoded 5s and authors have to precede `annotate` with a guard
        // `find` just to buy a longer wait.
        const result = validate({
          schemaKey: "annotation_v3",
          object: { outline: { selector: "#slow-widget", timeout: 15000 } },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.outline.timeout).to.equal(15000);
      });

      it("should reject an annotation_v3 target whose only field is a timeout", function () {
        // `timeout` is a deadline, not a way to find an element — it can't
        // satisfy the at-least-one-element-finding-field guard on its own.
        const result = validate({
          schemaKey: "annotation_v3",
          object: { outline: { timeout: 15000 } },
        });

        expect(result.valid).to.be.false;
      });

      it("should reject a non-integer annotation_v3 target timeout", function () {
        const result = validate({
          schemaKey: "annotation_v3",
          object: { outline: { selector: "#a", timeout: "soon" } },
        });

        expect(result.valid).to.be.false;
      });

      it("should validate an annotation_v3 object with a position target", function () {
        const named = validate({
          schemaKey: "annotation_v3",
          object: { text: { position: "top-right" }, label: "Demo data" },
        });
        expect(named.valid, named.errors).to.be.true;

        const point = validate({
          schemaKey: "annotation_v3",
          object: { arrow: { position: { x: 640, y: 220 } } },
        });
        expect(point.valid, point.errors).to.be.true;
      });

      it("should reject an annotation_v3 object with no type key", function () {
        const result = validate({
          schemaKey: "annotation_v3",
          object: { label: "Orphaned label" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an annotation_v3 object with more than one type key", function () {
        // Exactly one type key per annotation — two shapes in one object is
        // ambiguous about what should be drawn.
        const result = validate({
          schemaKey: "annotation_v3",
          object: { outline: "#a", blur: "#b" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should validate an annotation_v3 object with the full shared prop set", function () {
        const result = validate({
          schemaKey: "annotation_v3",
          object: {
            id: "redact-api-keys",
            blur: { elementAttribute: { "data-sensitive": true } },
            all: true,
            track: true,
            duration: 3500,
            position: "right",
            style: { intensity: 22, color: "#E11D48", strokeWidth: 3 },
            transition: { enter: "none", exit: "fade", durationMs: 400 },
          },
        });

        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject unknown annotation_v3 properties and bad style values", function () {
        const unknown = validate({
          schemaKey: "annotation_v3",
          object: { outline: "#a", bogus: true },
        });
        expect(unknown.valid).to.be.false;

        const badOpacity = validate({
          schemaKey: "annotation_v3",
          object: { outline: "#a", style: { opacity: 5 } },
        });
        expect(badOpacity.valid).to.be.false;

        const badTransition = validate({
          schemaKey: "annotation_v3",
          object: { outline: "#a", transition: { enter: "explode" } },
        });
        expect(badTransition.valid).to.be.false;
      });

      it("should not inject defaults into an annotation_v3 object", function () {
        // annotation_v3 is $ref'd from screenshot steps and the defaults
        // cascade alike; a schema-level default here would be force-injected
        // into every consumer and break the config→spec→test resolution.
        const result = validate({
          schemaKey: "annotation_v3",
          object: { outline: "#a" },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object).to.deep.equal({ outline: "#a" });
      });

      it("should not inject the target timeout default into an object target", function () {
        // The string form above never enters target_element_shape, so it
        // can't exercise the one `default` that shape carries. This does.
        //
        // `timeout` declares `"default": 5000` to document the wait on the
        // generated reference page, and it stays inert only because Ajv skips
        // defaults inside `anyOf` — which is how every target is reached. If
        // that ever changed, every annotation target would silently gain a
        // timeout it didn't ask for, and the runtime's own default (find's)
        // would stop being the one in charge.
        const result = validate({
          schemaKey: "annotation_v3",
          object: { outline: { selector: "#a" } },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object).to.deep.equal({ outline: { selector: "#a" } });
        expect(result.object.outline.timeout).to.equal(undefined);
      });

      it("should validate a screenshot step with an annotations array", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            screenshot: {
              path: "checkout.png",
              crop: { selector: "#checkout-panel", padding: 24 },
              annotations: [
                { outline: "#credit-card-number" },
                { badge: "#expiry", label: "2" },
                {
                  callout: { elementTestId: "cvv-input" },
                  label: "Never stored",
                  position: "right",
                  style: { maxWidth: 240 },
                },
                { blur: ".customer-email", all: true },
              ],
            },
          },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.screenshot.annotations).to.have.lengthOf(4);
      });

      it("should reject a screenshot annotations entry that isn't a valid annotation", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            screenshot: { path: "a.png", annotations: [{ label: "no type" }] },
          },
        });

        expect(result.valid).to.be.false;
      });

      // ADR 01218: masks take a string or an element target, never a position.
      it("should validate a screenshot mask of strings and element targets", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            screenshot: {
              path: "a.png",
              mask: ["#next-invoice", { elementText: "Last login" }, { selector: ".clock", timeout: 2000 }],
            },
          },
        });

        expect(result.valid, JSON.stringify(result.errors)).to.be.true;
        expect(result.object.screenshot.mask).to.have.lengthOf(3);
      });

      for (const [label, mask] of [
        ["an empty array", []],
        ["an empty string", [""]],
        ["a position target", [{ position: { x: 0, y: 0 } }]],
        ["an element object with no finding field", [{ timeout: 100 }]],
        ["an unknown key", [{ selector: ".a", color: "red" }]],
      ]) {
        it(`should reject a screenshot mask with ${label}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: { screenshot: { path: "a.png", mask } },
          });

          expect(result.valid).to.be.false;
        });
      }

      // ADR 01220: per-pixel color tolerance and an absolute changed-pixel cap.
      it("should validate screenshot threshold and maxDiffPixels, defaulting threshold to 0.1", function () {
        const withKeys = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "a.png", threshold: 0.2, maxDiffPixels: 150 } },
        });
        expect(withKeys.valid, JSON.stringify(withKeys.errors)).to.be.true;
        expect(withKeys.object.screenshot.maxDiffPixels).to.equal(150);

        const defaulted = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "a.png" } },
        });
        expect(defaulted.object.screenshot.threshold).to.equal(0.1);
        expect(defaulted.object.screenshot).to.not.have.property("maxDiffPixels");
      });

      for (const [label, extra] of [
        ["a threshold above 1", { threshold: 1.5 }],
        ["a negative threshold", { threshold: -0.1 }],
        ["a negative maxDiffPixels", { maxDiffPixels: -1 }],
        ["a fractional maxDiffPixels", { maxDiffPixels: 1.5 }],
      ]) {
        it(`should reject a screenshot with ${label}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: { screenshot: { path: "a.png", ...extra } },
          });

          expect(result.valid).to.be.false;
        });
      }

      // ADR 01221: capture-only CSS and settle-before-capture.
      it("should validate a screenshot with style and stable", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "a.png", style: ".banner { display: none; }", stable: true } },
        });

        expect(result.valid, JSON.stringify(result.errors)).to.be.true;
        expect(result.object.screenshot.style).to.equal(".banner { display: none; }");
        expect(result.object.screenshot.stable).to.equal(true);
      });

      // No schema default: an effective step without `stable` stays unchanged.
      it("should leave screenshot stable unset when omitted", function () {
        const result = validate({ schemaKey: "step_v3", object: { screenshot: { path: "a.png" } } });

        expect(result.valid, JSON.stringify(result.errors)).to.be.true;
        expect(result.object.screenshot).to.not.have.property("stable");
      });

      // ADR 01224: whole-page capture and frozen animations.
      it("should validate a screenshot with fullPage and animations", function () {
        for (const animations of ["allow", "disabled"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { screenshot: { path: "a.png", fullPage: true, animations } },
          });
          expect(result.valid, JSON.stringify(result.errors)).to.be.true;
          expect(result.object.screenshot.fullPage).to.equal(true);
          expect(result.object.screenshot.animations).to.equal(animations);
        }
      });

      // No schema defaults: an effective step without them stays unchanged.
      it("should leave screenshot fullPage and animations unset when omitted", function () {
        const result = validate({ schemaKey: "step_v3", object: { screenshot: { path: "a.png" } } });

        expect(result.valid, JSON.stringify(result.errors)).to.be.true;
        expect(result.object.screenshot).to.not.have.property("fullPage");
        expect(result.object.screenshot).to.not.have.property("animations");
      });

      it("should reject crop with fullPage, naming both keys", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "a.png", crop: "#header", fullPage: true } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.contain("set `crop` or `fullPage`, not both");
      });

      it("should allow crop with fullPage false", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "a.png", crop: "#header", fullPage: false } },
        });

        expect(result.valid, JSON.stringify(result.errors)).to.be.true;
      });

      for (const [label, screenshot] of [
        ["an empty style", { style: "" }],
        ["a non-string style", { style: { display: "none" } }],
        ["a non-boolean stable", { stable: "sometimes" }],
        ["a non-boolean fullPage", { fullPage: "yes" }],
        ["an unknown animations value", { animations: "paused" }],
      ]) {
        it(`should reject a screenshot with ${label}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: { screenshot: { path: "a.png", ...screenshot } },
          });

          expect(result.valid).to.be.false;
        });
      }

      it("should validate annotationDefaults at the config level", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {
            annotationDefaults: {
              color: "#E11D48",
              strokeWidth: 3,
              fontFamily: "Inter, system-ui, sans-serif",
              fontSize: 14,
              badge: { background: "#E11D48", color: "#FFFFFF" },
              callout: { background: "#1E293B", maxWidth: 280 },
              blur: { intensity: 14 },
              transition: { enter: "fade", exit: "fade", durationMs: 250 },
            },
          },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.annotationDefaults.color).to.equal("#E11D48");
      });

      it("should validate annotationDefaults overrides on specs and tests", function () {
        const result = validate({
          schemaKey: "spec_v3",
          object: {
            annotationDefaults: { color: "#7C3AED" },
            tests: [
              {
                annotationDefaults: { color: "#0EA5E9" },
                steps: [{ goTo: { url: "https://example.com" } }],
              },
            ],
          },
        });

        expect(result.valid, result.errors).to.be.true;
        expect(result.object.annotationDefaults.color).to.equal("#7C3AED");
        expect(result.object.tests[0].annotationDefaults.color).to.equal(
          "#0EA5E9"
        );
      });

      it("should not default annotationDefaults at any cascade level when unset", function () {
        // Same contract as autoScreenshot: absent must stay absent so the
        // runtime can resolve test > spec > config > built-in theme.
        const spec = validate({
          schemaKey: "spec_v3",
          object: {
            tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }],
          },
        });
        expect(spec.valid, spec.errors).to.be.true;
        expect(spec.object.annotationDefaults).to.equal(undefined);
        expect(spec.object.tests[0].annotationDefaults).to.equal(undefined);

        const config = validate({ schemaKey: "config_v3", object: {} });
        expect(config.valid, config.errors).to.be.true;
        expect(config.object.annotationDefaults).to.equal(undefined);
      });

      it("should validate an annotate step's add, update, and clear forms", function () {
        const add = validate({
          schemaKey: "step_v3",
          object: {
            annotate: {
              add: [
                { id: "guide", callout: "#totp", label: "Only with 2FA on" },
                { id: "redact", blur: { selector: ".key" }, all: true, track: true },
              ],
            },
          },
        });
        expect(add.valid, add.errors).to.be.true;

        const update = validate({
          schemaKey: "step_v3",
          object: {
            annotate: { update: [{ id: "guide", callout: "#metadata-url" }] },
          },
        });
        expect(update.valid, update.errors).to.be.true;

        const clearAll = validate({
          schemaKey: "step_v3",
          object: { annotate: { clear: true } },
        });
        expect(clearAll.valid, clearAll.errors).to.be.true;

        const clearSome = validate({
          schemaKey: "step_v3",
          object: { annotate: { clear: ["guide", "redact"] } },
        });
        expect(clearSome.valid, clearSome.errors).to.be.true;

        const combined = validate({
          schemaKey: "step_v3",
          object: {
            annotate: { add: [{ outline: "#a" }], clear: ["old"] },
          },
        });
        expect(combined.valid, combined.errors).to.be.true;
      });

      it("should require an id on every annotate update entry", function () {
        // `update` addresses an annotation that's already on screen, so
        // without an id there's nothing to address.
        const result = validate({
          schemaKey: "step_v3",
          object: { annotate: { update: [{ callout: "#a", label: "x" }] } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an empty annotate step", function () {
        // An annotate that neither adds, updates, nor clears is a no-op the
        // author didn't mean to write.
        const result = validate({
          schemaKey: "step_v3",
          object: { annotate: {} },
        });

        expect(result.valid).to.be.false;
      });

      it("should reject annotate entries that aren't valid annotations", function () {
        const noType = validate({
          schemaKey: "step_v3",
          object: { annotate: { add: [{ label: "orphan" }] } },
        });
        expect(noType.valid).to.be.false;

        const twoTypes = validate({
          schemaKey: "step_v3",
          object: { annotate: { add: [{ outline: "#a", blur: "#b" }] } },
        });
        expect(twoTypes.valid).to.be.false;

        const unknown = validate({
          schemaKey: "step_v3",
          object: { annotate: { add: [{ outline: "#a" }], bogus: true } },
        });
        expect(unknown.valid).to.be.false;
      });

      it("should keep clear's boolean form a boolean rather than coercing it", function () {
        // AJV runs with coerceTypes; a leading array/string branch could turn
        // `true` into something else. The boolean branch comes first.
        const result = validate({
          schemaKey: "step_v3",
          object: { annotate: { clear: true } },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.annotate.clear).to.equal(true);
      });

      it("should list annotate as a markup action", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: {
            fileTypes: [
              {
                name: "markdown",
                extensions: [".md"],
                markup: [
                  { name: "annotateStep", regex: ["x"], actions: ["annotate"] },
                ],
              },
            ],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject an invalid annotationDefaults theme", function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { annotationDefaults: { color: 5, bogus: true } },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    describe("invalid objects", function () {
      it("should return error for invalid step_v3 object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { invalidProperty: "value" },
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors.length).to.be.greaterThan(0);
      });

      it("should return error for object missing required properties", function () {
        const result = validate({
          schemaKey: "goTo_v3",
          object: {},
        });

        expect(result.valid).to.be.false;
        expect(result.errors).to.include("required");
      });
    });

    // ADR 01166: config `reporters` takes the seven public names, exactly.
    describe("config reporters", function () {
      const reporters = (list) => validate({ schemaKey: "config_v3", object: { reporters: list } }).valid;

      it("accepts each public reporter name", function () {
        expect(reporters(["terminal", "json", "html", "runFolder", "junit", "markdown", "cucumber"])).to.be.true;
      });

      it("rejects other spellings and internal reporters", function () {
        expect(reporters(["JSON"])).to.be.false;
        expect(reporters(["plainReporter"])).to.be.false;
        expect(reporters(["htm"])).to.be.false;
      });
    });

    describe("structuredErrors option", function () {
      it("omits errorObjects by default", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { invalidProperty: "value" },
        });

        expect(result.valid).to.be.false;
        expect(result.errorObjects).to.be.undefined;
      });

      it("returns raw AJV error objects when requested", function () {
        const result = validate({
          schemaKey: "goTo_v3",
          object: {},
          structuredErrors: true,
        });

        expect(result.valid).to.be.false;
        expect(result.errorObjects).to.be.an("array");
        expect(result.errorObjects.length).to.be.greaterThan(0);
        // Each entry is a real AJV error object with the fields the LSP maps to ranges.
        const err = result.errorObjects[0];
        expect(err).to.have.property("instancePath");
        expect(err).to.have.property("keyword");
        expect(err).to.have.property("params");
        // The string form is still produced alongside the structured form.
        expect(result.errors).to.be.a("string").with.length.greaterThan(0);
      });

      it("returns an empty errorObjects array for a valid object when requested", function () {
        const result = validate({
          schemaKey: "goTo_v3",
          object: { url: "https://example.com" },
          structuredErrors: true,
        });

        expect(result.valid).to.be.true;
        expect(result.errorObjects).to.be.an("array").that.is.empty;
      });

      it("surfaces errorObjects on the no-compatible-match path", function () {
        // step_v3 has compatible v2 schemas; an object matching none of them
        // exercises the compatible-schema no-match branch.
        const result = validate({
          schemaKey: "step_v3",
          object: { notAnAction: true },
          structuredErrors: true,
        });

        expect(result.valid).to.be.false;
        expect(result.errorObjects).to.be.an("array");
        expect(result.errorObjects.length).to.be.greaterThan(0);
      });

      it("returns errorObjects when the schema key is not found", function () {
        const result = validate({
          schemaKey: "nonexistent_schema",
          object: { test: "value" },
          structuredErrors: true,
        });

        expect(result.valid).to.be.false;
        expect(result.errorObjects).to.be.an("array").that.is.empty;
      });
    });

    // ADR 01320: validate() reports a v2 upgrade, and common names the v3 form.
    describe("upgradedFrom and v2DeprecationWarning", function () {
      it("reports the v2 schema key a step, spec, and config upgraded from", function () {
        expect(validate({ schemaKey: "step_v3", object: { action: "goTo", url: "https://example.com" } }).upgradedFrom).to.equal("goTo_v2");
        const spec = { id: "s", tests: [{ id: "t", steps: [{ action: "runShell", command: "echo hi" }] }] };
        expect(validate({ schemaKey: "spec_v3", object: spec, addDefaults: false }).upgradedFrom).to.equal("spec_v2");
        expect(validate({ schemaKey: "config_v3", object: { runTests: { input: "./docs" } } }).upgradedFrom).to.equal("config_v2");
      });

      it("leaves upgradedFrom unset for v3 and invalid input", function () {
        expect(validate({ schemaKey: "step_v3", object: { goTo: "https://example.com" } })).to.not.have.property("upgradedFrom");
        expect(validate({ schemaKey: "step_v3", object: { action: "nope" } })).to.not.have.property("upgradedFrom");
      });

      it("names the v3 form for every v2 schema validate() upgrades", function () {
        expect(v2DeprecationWarning("goTo_v2")).to.equal(
          'The v2 step form `{"action": "goTo"}` is deprecated. Use the v3 form, with the action name as the key: `{"goTo": …}`.',
        );
        expect(v2DeprecationWarning("typeKeys_v2")).to.include('`{"type": …}`');
        expect(v2DeprecationWarning("saveScreenshot_v2")).to.include('`{"screenshot": …}`');
        expect(v2DeprecationWarning("startRecording_v2")).to.include('`{"record": …}`');
        expect(v2DeprecationWarning("stopRecording_v2")).to.include('`{"stopRecord": …}`');
        expect(v2DeprecationWarning("setVariables_v2")).to.include('`{"loadVariables": …}`');
        expect(v2DeprecationWarning("spec_v2")).to.equal(
          'The v2 spec format is deprecated. Use the v3 format: `specId` and `testId` instead of `id`, and the action name as each step\'s key, such as `{"goTo": …}`.',
        );
        expect(v2DeprecationWarning("config_v2")).to.equal(
          "The v2 config format is deprecated. Use the v3 format: top-level `input` instead of `runTests.input`, and `loadVariables` instead of `envVariables`.",
        );
        for (const key of ["test_v2", "context_v2", "openApi_v2"]) {
          expect(v2DeprecationWarning(key)).to.match(/^The v2 .* is deprecated\. Use the v3 format: /);
        }
      });
    });

    describe("backward compatibility (v2 to v3 transformation)", function () {
      it("should transform and validate goTo_v2 as step_v3", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "goTo",
            url: "https://example.com",
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.goTo).to.be.an("object");
        expect(result.object.goTo.url).to.equal("https://example.com");
      });

      it("should transform and validate find_v2 as step_v3", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "find",
            selector: "#myElement",
            matchText: "Hello",
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.find).to.be.an("object");
        expect(result.object.find.selector).to.equal("#myElement");
        expect(result.object.find.elementText).to.equal("Hello");
      });

      it("should transform and validate checkLink_v2 as step_v3", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "checkLink",
            url: "https://example.com",
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.checkLink).to.be.an("object");
        expect(result.object.checkLink.url).to.equal("https://example.com");
      });

      it("should transform wait_v2 to step_v3 via validate", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "wait",
            duration: 3000,
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.wait).to.equal(3000);
      });

      it("should transform wait_v2 with missing duration to step_v3 via validate", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "wait",
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.wait).to.equal(5000);
      });

      it("should transform typeKeys_v2 with delay to step_v3 with inputDelay", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "typeKeys",
            keys: "Hello",
            delay: 100,
          },
        });

        expect(result.valid).to.be.true;
        expect(result.object.type).to.be.an("object");
        // The effective step lists the keys (ADR 01175).
        expect(result.object.type.keys).to.deep.equal(["Hello"]);
        expect(result.object.type.inputDelay).to.equal(100);
      });
    });

    describe("object cloning", function () {
      it("should not modify the original object", function () {
        const original = { goTo: { url: "https://example.com" } };
        const originalCopy = JSON.parse(JSON.stringify(original));

        validate({
          schemaKey: "step_v3",
          object: original,
        });

        // Original should be unchanged
        expect(original).to.deep.equal(originalCopy);
      });
    });

    // Phase 3.2 clone-strategy invariants. These pin the four contracts the
    // clone exists to protect BEFORE the internal refactor (probe candidate
    // schemas with a non-mutating validator; clone once for the winning
    // mutate-with-defaults pass; structuredClone where JSON-value semantics
    // hold). They must hold identically before and after the refactor.
    describe("clone strategy invariants (phase 3.2)", function () {
      // (a) caller's object is never mutated — direct (non-compat) path.
      it("does not mutate the caller's object on the direct path", function () {
        const original = { goTo: { url: "https://example.com" } };
        const originalCopy = JSON.parse(JSON.stringify(original));
        const result = validate({ schemaKey: "step_v3", object: original });
        expect(result.valid, result.errors).to.be.true;
        expect(original).to.deep.equal(originalCopy);
        // The returned (defaulted) object is a distinct clone, not the input.
        expect(result.object).to.not.equal(original);
      });

      // (a) caller's object is never mutated — compatible-schema transform path.
      // A bare { url, statusCodes } is not a valid step_v3 directly, so it falls
      // through the compatible-schema probe (checkLink_v2) and the v2->v3
      // transform — the exact code being optimized. The caller's object must
      // survive with no v2 defaults, coercions, or v3 transform leaked back.
      it("does not mutate the caller's object on the compatible-schema path", function () {
        const original = {
          action: "checkLink",
          url: "https://example.com",
          statusCodes: [200, 201],
        };
        const originalCopy = JSON.parse(JSON.stringify(original));
        const result = validate({ schemaKey: "step_v3", object: original });
        expect(result.valid, result.errors).to.be.true;
        expect(original).to.deep.equal(originalCopy);
      });

      // (d) the compatible-schema selection picks the same schema, and (b) the
      // returned object carries the transformed shape + applied defaults.
      it("selects the compatible schema and returns the transformed, defaulted object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            action: "checkLink",
            url: "https://example.com",
            statusCodes: [200, 201],
          },
        });
        expect(result.valid, result.errors).to.be.true;
        // checkLink_v2 was the selected compatible schema and was transformed
        // into a v3 checkLink step.
        expect(result.object.checkLink.url).to.equal("https://example.com");
        expect(result.object.checkLink.statusCodes).to.deep.equal([200, 201]);
        // The target-schema pass applied its dynamic stepId default.
        expect(result.object.stepId).to.be.a("string").and.not.equal("");
      });

      // (d) selection on a multi-candidate schema (config_v3 <- config_v2).
      it("selects config_v2 for a v2-shaped config and returns the restructured object", function () {
        const original = {
          runTests: { input: "./docs", output: "./output" },
          logLevel: "info",
        };
        const originalCopy = JSON.parse(JSON.stringify(original));
        const result = validate({ schemaKey: "config_v3", object: original });
        expect(result.valid, result.errors).to.be.true;
        // config_v2 restructures runTests.input up to the top level.
        expect(result.object.input).to.exist;
        expect(result.object.runTests).to.be.undefined;
        expect(original).to.deep.equal(originalCopy);
      });

      // (d) REGRESSION GUARD: a compatible schema whose *validity* depends on an
      // AJV default must still be selected. config_v2's telemetry.send is
      // required AND has a default, so a v2 config that includes a telemetry
      // object but omits `send` is valid only once useDefaults fills it. The
      // non-mutating probe doesn't apply defaults, so this must fall back to the
      // mutating probe rather than be rejected outright (as the old
      // clone-per-candidate mutating loop accepted it).
      it("selects a compatible schema whose validity needs a default (config_v2 telemetry.send)", function () {
        const original = {
          runTests: { input: "./docs" },
          telemetry: { userId: "abc" }, // note: `send` omitted -> relies on default
        };
        const originalCopy = JSON.parse(JSON.stringify(original));
        const result = validate({ schemaKey: "config_v3", object: original });
        expect(result.valid, result.errors).to.be.true;
        // Restructured to v3 (input hoisted) with the telemetry default applied.
        expect(result.object.input).to.exist;
        expect(result.object.telemetry.send).to.equal(true);
        expect(original).to.deep.equal(originalCopy);
      });

      // (b)/(c) addDefaults=false returns the ORIGINAL object (no defaults, not
      // a clone) and reports the same validity — unchanged by the refactor.
      it("returns the original object unchanged when addDefaults=false and valid", function () {
        const original = { goTo: { url: "https://example.com" } };
        const result = validate({
          schemaKey: "step_v3",
          object: original,
          addDefaults: false,
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object).to.equal(original);
        expect(result.object.stepId).to.be.undefined;
      });

      // (c) an object matching neither the target nor any compatible schema is
      // reported invalid with errors, and the original is returned untouched.
      it("reports invalid (with errors) when no compatible schema matches", function () {
        const original = { config_but: "not really", nonsense: 42 };
        const originalCopy = JSON.parse(JSON.stringify(original));
        const result = validate({ schemaKey: "step_v3", object: original });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string").and.not.equal("");
        expect(result.object).to.deep.equal(originalCopy);
      });

      // structuredClone-based clone must faithfully copy nested arrays/objects
      // (deep independence) exactly like the JSON clone did.
      it("deep-clones nested structures so mutations do not alias the input", function () {
        const original = {
          httpRequest: {
            url: "https://example.com",
            request: { headers: { A: "1" }, parameters: { p: [1, 2, 3] } },
          },
        };
        const originalCopy = JSON.parse(JSON.stringify(original));
        const result = validate({ schemaKey: "step_v3", object: original });
        expect(result.valid, result.errors).to.be.true;
        // Mutating the returned clone must not touch the caller's nested data.
        result.object.httpRequest.request.parameters.p.push(4);
        expect(original).to.deep.equal(originalCopy);
      });
    });

    const counts = { pass: 1, fail: 0, warning: 0, skipped: 0 };
    const summary = { specs: counts, tests: counts, contexts: counts, steps: counts };

    describe("report_v3 summary", function () {
      const specs = [{ tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }] }];

      it("should require a summary", function () {
        const result = validate({ schemaKey: "report_v3", object: { specs } });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("summary");
      });

      it("should accept the empty specs of a run that matched nothing", function () {
        const zero = { pass: 0, fail: 0, warning: 0, skipped: 0 };
        const object = {
          summary: { specs: zero, tests: zero, contexts: zero, steps: zero },
          durationMs: 0,
          specs: [],
        };
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid, result.errors).to.be.true;
      });

      for (const [name, broken] of [
        ["a missing level", { specs: counts, tests: counts, contexts: counts }],
        ["a missing count", { ...summary, steps: { pass: 1, fail: 0, warning: 0 } }],
        ["a negative count", { ...summary, steps: { ...counts, pass: -1 } }],
        ["a fractional count", { ...summary, steps: { ...counts, pass: 0.5 } }],
        ["an unknown count", { ...summary, steps: { ...counts, flaky: 1 } }],
      ]) {
        it(`should reject ${name}`, function () {
          const result = validate({ schemaKey: "report_v3", object: { summary: broken, specs } });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("summary");
        });
      }

      it("should declare result fields on every node, with known values only", function () {
        const node = { result: "PASS", resultDescription: "ok" };
        const object = {
          summary,
          specs: [
            {
              ...node,
              tests: [
                {
                  ...node,
                  contexts: [
                    {
                      ...node,
                      steps: [{ ...node, goTo: { url: "https://example.com" } }],
                    },
                  ],
                },
              ],
            },
          ],
        };
        const valid = validate({ schemaKey: "report_v3", object });
        expect(valid.valid, valid.errors).to.be.true;

        const broken = structuredClone(object);
        broken.specs[0].tests[0].result = "BROKEN";
        const invalid = validate({ schemaKey: "report_v3", object: broken });
        expect(invalid.valid).to.be.false;
        expect(invalid.errors).to.include("result");

        const brokenStep = structuredClone(object);
        brokenStep.specs[0].tests[0].contexts[0].steps[0].result = "BROKEN";
        const invalidStep = validate({ schemaKey: "report_v3", object: brokenStep });
        expect(invalidStep.valid).to.be.false;
        expect(invalidStep.errors).to.include("result");
      });

      describe("a context's autoRecording", function () {
        const zero = { pass: 0, fail: 0, warning: 0, skipped: 0 };
        const reportWith = (autoRecording) => ({
          summary: { specs: zero, tests: zero, contexts: zero, steps: zero },
          specs: [
            {
              tests: [
                {
                  contexts: [{ result: "PASS", autoRecording, steps: [{ goTo: { url: "https://example.com" } }] }],
                },
              ],
            },
          ],
        });
        const validates = (autoRecording) =>
          validate({ schemaKey: "report_v3", object: reportWith(autoRecording), addDefaults: false });

        it("should accept a saved recording and its metadata", function () {
          const result = validates({
            result: "PASS",
            recordingPath: "specs/s/tests/t/contexts/c/recordings/c.mp4",
            startedAt: "2026-11-06T02:33:29.010Z",
            format: "mp4",
            duration: 8.1,
            width: 1280,
            height: 720,
            fps: 30,
          });
          expect(result.valid, result.errors).to.be.true;
        });

        it("should accept a recording that has only a result and its reason", function () {
          const result = validates({ result: "SKIPPED", resultDescription: "Skipped: no display." });
          expect(result.valid, result.errors).to.be.true;
        });

        it("should accept a failed recording's resultCode and resultHint (ADR 01194)", function () {
          const result = validates({
            result: "FAIL",
            resultDescription: "invalid session id",
            resultCode: "environment",
            resultHint: "Rerun the context.",
          });
          expect(result.valid, result.errors).to.be.true;
        });

        for (const [name, broken] of [
          ["an unknown key", { result: "PASS", engine: "ffmpeg" }],
          ["no result", { recordingPath: "c.mp4" }],
          ["an unknown result", { result: "BROKEN" }],
          ["an unknown resultCode", { result: "FAIL", resultCode: "network" }],
        ]) {
          it(`should reject ${name}`, function () {
            expect(validates(broken).valid).to.be.false;
          });
        }
      });
    });

    describe("report_v3 warm block", function () {
      const minimalSpecs = [
        { tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }] },
      ];
      const warmTask = {
        name: "browser-install:chrome",
        kind: "browser-install",
        outcome: "warmed",
        durationMs: 900,
      };

      it("should validate a report_v3 object with a warm block", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: {
            summary,
            specs: minimalSpecs,
            warm: {
              durationMs: 1234,
              tasks: [
                warmTask,
                {
                  name: "wda-check",
                  kind: "wda-check",
                  outcome: "skipped",
                  durationMs: 3,
                  note: "no prebuilt WebDriverAgent",
                },
              ],
            },
          },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.warm.tasks[0].kind).to.equal("browser-install");
      });

      it("should validate a report_v3 object without a warm block (back-compat)", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: { summary, specs: minimalSpecs },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.warm).to.equal(undefined);
      });

      it("should reject a warm task with an unknown outcome", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: {
            summary,
            specs: minimalSpecs,
            warm: {
              durationMs: 1,
              tasks: [{ ...warmTask, outcome: "exploded" }],
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("outcome");
      });

      it("should reject a warm task with an unknown kind", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: {
            summary,
            specs: minimalSpecs,
            warm: {
              durationMs: 1,
              tasks: [{ ...warmTask, kind: "coffee" }],
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("kind");
      });

      it("should reject a warm task missing required fields", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: {
            summary,
            specs: minimalSpecs,
            warm: {
              durationMs: 1,
              tasks: [{ name: "x", outcome: "warmed", durationMs: 1 }],
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("kind");
      });

      it("should reject unknown properties inside the warm block", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: {
            summary,
            specs: minimalSpecs,
            warm: { durationMs: 1, tasks: [], extra: true },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    describe("report_v3 durationMs", function () {
      const minimalSpecs = [
        { tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }] },
      ];
      // Negative cases must fail on the `minimum`/`integer` constraint, not on
      // `additionalProperties` — otherwise they'd pass identically against a
      // schema that never declared `durationMs` at all.
      const expectConstraintError = (errors) => {
        expect(errors).to.be.a("string");
        expect(errors).to.include("durationMs");
        expect(errors).to.not.include("additional properties");
      };
      // A fully timed report: `durationMs` on the run, spec, test, resolved
      // context, and step nodes. System-populated output, never authored.
      const timedReport = {
        summary,
        durationMs: 5000,
        specs: [
          {
            durationMs: 4000,
            tests: [
              {
                durationMs: 4000,
                contexts: [
                  {
                    durationMs: 4000,
                    steps: [
                      { goTo: { url: "https://example.com" }, durationMs: 900 },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      it("should validate durationMs on every report node", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: structuredClone(timedReport),
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.errors).to.equal("");
        expect(result.object.durationMs).to.equal(5000);
        expect(result.object.specs[0].durationMs).to.equal(4000);
        expect(result.object.specs[0].tests[0].durationMs).to.equal(4000);
        expect(
          result.object.specs[0].tests[0].contexts[0].durationMs
        ).to.equal(4000);
        expect(
          result.object.specs[0].tests[0].contexts[0].steps[0].durationMs
        ).to.equal(900);
      });

      it("should validate a report_v3 object without durationMs (back-compat)", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: { summary, specs: minimalSpecs },
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.durationMs).to.equal(undefined);
      });

      it("should accept a zero durationMs", function () {
        const object = structuredClone(timedReport);
        object.specs[0].tests[0].contexts[0].steps[0].durationMs = 0;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject a negative run durationMs", function () {
        const object = structuredClone(timedReport);
        object.durationMs = -1;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expectConstraintError(result.errors);
      });

      it("should reject a fractional step durationMs", function () {
        const object = structuredClone(timedReport);
        object.specs[0].tests[0].contexts[0].steps[0].durationMs = 12.5;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expectConstraintError(result.errors);
      });

      it("should reject a negative test durationMs", function () {
        const object = structuredClone(timedReport);
        object.specs[0].tests[0].durationMs = -5;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expectConstraintError(result.errors);
      });

      it("should reject a negative context durationMs", function () {
        const object = structuredClone(timedReport);
        object.specs[0].tests[0].contexts[0].durationMs = -5;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expectConstraintError(result.errors);
      });

      it("should reject a negative spec durationMs", function () {
        const object = structuredClone(timedReport);
        object.specs[0].durationMs = -5;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expectConstraintError(result.errors);
      });
    });

    // ADR 01175: version 5 tightens the browser actions.
    describe("browser action bounds", function () {
      const check = (object) => validate({ schemaKey: "step_v3", object });

      for (const value of [true, false]) {
        it(`rejects click: ${value} and says how to click that text`, function () {
          const result = validate({ schemaKey: "step_v3", object: { click: value }, structuredErrors: true });
          expect(result.valid).to.be.false;
          expect(result.errorObjects.filter((error) => error.instancePath === "/click").map((error) => error.message)).to.deep.equal([
            `must be string or object (got ${value}). To click an element whose text is "${value}", quote it: "click": "${value}"`,
          ]);
        });
      }

      it('keeps click: "true" as the text of the element to click', function () {
        const result = check({ click: "true" });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.click).to.equal("true");
      });

      for (const click of [true, false, "left", "right", "middle", { button: "right" }, { duration: 800 }]) {
        it(`accepts find.click: ${JSON.stringify(click)}`, function () {
          const result = check({ find: { selector: "#a", click } });
          expect(result.valid, result.errors).to.be.true;
        });
      }

      // Version 4 took the whole click_v3 object here. Now the object only says
      // how to click, and a whole variable can't stand in for it.
      for (const click of [{ selector: "#b" }, { button: "right", timeout: 100 }, "$BTN"]) {
        it(`rejects find.click: ${JSON.stringify(click)}`, function () {
          expect(check({ find: { selector: "#a", click } }).valid).to.be.false;
        });
      }

      it("rejects a find.click string that isn't a button", function () {
        const result = check({ find: { selector: "#a", click: "Submit" } });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include('/find/click must be equal to one of the allowed values ({"allowedValues":["left","right","middle"]})');
      });

      for (const locator of ["selector", "elementText", "elementId", "elementTestId", "elementClass", "elementAttribute", "elementAria", "elementImage", "frame"]) {
        it(`rejects find.type with its own ${locator}, and names it`, function () {
          const value = locator === "elementAttribute" ? { a: "b" } : "x";
          const object = { find: { selector: "#a", type: { keys: "x", [locator]: value } } };
          const result = validate({ schemaKey: "step_v3", object, structuredErrors: true });
          expect(result.valid).to.be.false;
          expect(result.errorObjects.filter((error) => error.instancePath === "/find/type").map((error) => error.message)).to.deep.equal([
            `must not set \`${locator}\` (\`find\` already locates the element)`,
          ]);
        });
      }

      it("accepts find.type without a locator", function () {
        expect(check({ find: { selector: "#a", type: { keys: "x" } } }).valid).to.be.true;
      });

      for (const [name, step] of [
        ["click.timeout", { click: { selector: "#a", timeout: -1 } }],
        ["find.timeout", { find: { selector: "#a", timeout: -1 } }],
        ["type.inputDelay", { type: { keys: "a", inputDelay: -10 } }],
        ["dragAndDrop.source.timeout", { dragAndDrop: { source: { selector: "#a", timeout: -1 }, target: "b" } }],
        ["annotate target timeout", { annotate: { add: [{ outline: { selector: "#a", timeout: -1 } }] } }],
      ]) {
        it(`rejects a negative ${name}`, function () {
          const result = check(step);
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("must be >= 0");
        });
      }

      // Ajv runs with coerceTypes, and in a union the first branch with a `type`
      // rewrites values meant for later ones (ADR 01161).
      const attr = (value) => ({ "data-x": value });
      // Each case is [authored step, path to the value, expected validated value].
      // #816's rows for `click: true`/`false` moved to the rejections above, and a
      // clicking find.click is its button in the effective step (ADR 01175).
      for (const [step, keys, expected] of [
        [{ find: { selector: "#a", click: false } }, ["find", "click"], false],
        [{ find: { selector: "#a", click: true } }, ["find", "click"], { button: "left" }],
        [{ find: { selector: "#a", click: "right" } }, ["find", "click"], { button: "right" }],
        [{ click: "true" }, ["click"], "true"],
        [{ click: "false" }, ["click"], "false"],
        // A true that survives coercion becomes the effective step's 5000. A
        // true coerced to 1 would stay 1.
        [{ wait: true }, ["wait"], 5000],
        [{ wait: false }, ["wait"], false],
        [{ wait: 1 }, ["wait"], 1],
        [{ wait: 0 }, ["wait"], 0],
        [{ wait: "5000" }, ["wait"], 5000],
        [{ wait: "true" }, ["wait"], 5000],
        [{ wait: "$WAIT" }, ["wait"], "$WAIT"],
        [{ record: false }, ["record"], false],
        // "true" becomes `true`, which the effective step expands to its named file (ADR 01173).
        [{ stepId: "s", record: "true" }, ["record", "path"], "s.mp4"],
        [{ screenshot: false }, ["screenshot"], false],
        [{ find: { elementAttribute: { disabled: false } } }, ["find", "elementAttribute", "disabled"], false],
        [{ find: { elementAttribute: attr(true) } }, ["find", "elementAttribute", "data-x"], true],
        [{ find: { elementAttribute: attr("true") } }, ["find", "elementAttribute", "data-x"], "true"],
        [{ find: { elementAttribute: attr(5) } }, ["find", "elementAttribute", "data-x"], 5],
        [{ find: { elementAttribute: attr("5") } }, ["find", "elementAttribute", "data-x"], "5"],
        [{ click: { elementAttribute: attr(false) } }, ["click", "elementAttribute", "data-x"], false],
        [{ type: { keys: "a", elementAttribute: attr(true) } }, ["type", "elementAttribute", "data-x"], true],
        [{ dragAndDrop: { source: { elementAttribute: attr("true") }, target: "b" } }, ["dragAndDrop", "source", "elementAttribute", "data-x"], "true"],
        [{ annotate: { add: [{ outline: { elementAttribute: attr(true) } }] } }, ["annotate", "add", 0, "outline", "elementAttribute", "data-x"], true],
        [{ annotate: { add: [{ outline: { elementAttribute: attr("true") } }] } }, ["annotate", "add", 0, "outline", "elementAttribute", "data-x"], "true"],
      ]) {
        it(`keeps ${JSON.stringify(step)} as ${JSON.stringify(expected)}`, function () {
          const result = check(step);
          expect(result.valid, result.errors).to.be.true;
          expect(keys.reduce((value, key) => value[key], result.object)).to.deep.equal(expected);
        });
      }
    });

    describe("config_v3 compareTo", function () {
      for (const value of ["previous", "./results/testResults.json", false]) {
        it(`should accept compareTo ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { compareTo: value } });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.compareTo).to.equal(value);
        });
      }

      for (const value of [true, "", "  "]) {
        it(`should reject compareTo ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { compareTo: value } });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("compareTo");
        });
      }

      it("should leave compareTo unset when it's absent", function () {
        const result = validate({ schemaKey: "config_v3", object: {} });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object).to.not.have.property("compareTo");
      });
    });

    describe("config_v3 codeLanguages", function () {
      const accepts = {
        "a new language": { lua: { file: "main.lua", run: "lua {file}" } },
        "a compile command": { zig: { file: "main.zig", compile: "zig build-exe {file}", run: "{output}" } },
        "a built-in with only run": { typescript: { run: "npx tsx {file}" } },
        "a built-in with only file": { go: { file: "app.go" } },
        "an empty built-in entry": { python: {} },
        "tools on a new language": { lua: { file: "main.lua", run: "lua {file}", tools: ["lua@5.4"] } },
        "tools on a built-in": { python: { tools: ["python@3.12", "uv@latest"] } },
      };
      for (const [name, codeLanguages] of Object.entries(accepts)) {
        it(`should accept ${name}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { codeLanguages } });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.codeLanguages).to.deep.equal(codeLanguages);
        });
      }

      const rejects = {
        "a new language without run": { lua: { file: "main.lua" } },
        "a new language without file": { lua: { run: "lua {file}" } },
        "compile without run": { go: { compile: "go build" } },
        "a short name as a key": { ts: { run: "npx tsx {file}" } },
        "a file with a folder": { lua: { file: "src/main.lua", run: "lua {file}" } },
        "a file with a shell character": { lua: { file: "main;x.lua", run: "lua {file}" } },
        "a file with a space": { lua: { file: "my main.lua", run: "lua {file}" } },
        "an empty run": { lua: { file: "main.lua", run: " " } },
        "an unknown key": { lua: { file: "main.lua", run: "lua {file}", command: "lua" } },
        "a bad name": { "1lua": { file: "main.lua", run: "lua {file}" } },
        "empty tools": { python: { tools: [] } },
        "a tool without a version": { python: { tools: ["python"] } },
        "a tool with a space": { python: { tools: ["python @3.12"] } },
        "tools as a string": { python: { tools: "python@3.12" } },
      };
      for (const [name, codeLanguages] of Object.entries(rejects)) {
        it(`should reject ${name}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { codeLanguages } });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("codeLanguages");
        });
      }
    });

    describe("config_v3 codeToolchains", function () {
      it("should default to auto", function () {
        const result = validate({ schemaKey: "config_v3", object: {} });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.codeToolchains).to.equal("auto");
      });
      for (const value of ["auto", "installed", "managed"]) {
        it(`should accept codeToolchains ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { codeToolchains: value } });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.codeToolchains).to.equal(value);
        });
      }
      for (const value of ["download", "", true]) {
        it(`should reject codeToolchains ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { codeToolchains: value } });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("codeToolchains");
        });
      }
    });

    describe("config_v3 failOn", function () {
      for (const value of ["any", "new"]) {
        it(`should accept failOn ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { failOn: value } });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.failOn).to.equal(value);
        });
      }

      for (const value of ["x", true]) {
        it(`should reject failOn ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { failOn: value } });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("failOn");
        });
      }

      it("should default failOn to any", function () {
        const result = validate({ schemaKey: "config_v3", object: {} });
        expect(result.object.failOn).to.equal("any");
      });
    });

    describe("report_v3 comparison", function () {
      const comparedReport = () => ({
        comparison: {
          previous: {
            runId: "2026-11-06T02-33-28-631Z",
            startedAt: "2026-11-06T02:33:28.631Z",
            docDetectiveVersion: "5.4.0",
            path: "/repo/.doc-detective/runs/2026-11-06T02-33-28-631Z/testResults.json",
          },
          summary: { new: 1, existing: 0, fixed: 1 },
        },
        summary: Object.fromEntries(
          ["specs", "tests", "contexts", "steps"].map((level) => [
            level,
            { pass: 1, fail: 1, warning: 0, skipped: 0 },
          ])
        ),
        specs: [
          {
            tests: [
              {
                contexts: [
                  { contextId: "a", result: "FAIL", failureStatus: "new", steps: [{ runShell: "exit 1" }] },
                  { contextId: "b", result: "PASS", failureStatus: "fixed", steps: [{ runShell: "exit 0" }] },
                ],
              },
            ],
          },
        ],
      });

      it("should validate a comparison and each context's failureStatus", function () {
        const result = validate({ schemaKey: "report_v3", object: comparedReport() });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.comparison.summary).to.deep.equal({ new: 1, existing: 0, fixed: 1 });
        expect(result.object.specs[0].tests[0].contexts[1].failureStatus).to.equal("fixed");
      });

      it("should reject an unknown failureStatus", function () {
        const object = comparedReport();
        object.specs[0].tests[0].contexts[0].failureStatus = "flaky";
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("failureStatus");
      });

      it("should reject a comparison without a summary", function () {
        const object = comparedReport();
        delete object.comparison.summary;
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("summary");
      });
    });

    describe("report_v3 run metadata", function () {
      // The run environment and start times (ADR 01163). System-populated
      // output, never authored.
      const metadataReport = {
        runId: "2026-11-06T02-33-28-631Z",
        startedAt: "2026-11-06T02:33:28.631Z",
        environment: {
          platform: "linux",
          arch: "x64",
          docDetectiveVersion: "4.42.0",
          nodeVersion: "24.15.0",
          osRelease: "6.8.0-1017-azure",
        },
        summary: Object.fromEntries(
          ["specs", "tests", "contexts", "steps"].map((level) => [
            level,
            { pass: 1, fail: 0, warning: 0, skipped: 0 },
          ])
        ),
        specs: [
          {
            tests: [
              {
                contexts: [
                  {
                    contextId: "default",
                    startedAt: "2026-11-06T02:33:28.640Z",
                    browser: { name: "chrome", version: "131.0.6778.85" },
                    driver: { name: "chromedriver", version: "131.0.6778.85" },
                    steps: [
                      {
                        goTo: { url: "https://example.com" },
                        startedAt: "2026-11-06T02:33:28.645Z",
                        durationMs: 138,
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      it("should validate the environment and start times", function () {
        const result = validate({
          schemaKey: "report_v3",
          object: structuredClone(metadataReport),
        });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.environment).to.deep.equal(
          metadataReport.environment
        );
        const context = result.object.specs[0].tests[0].contexts[0];
        expect(context.startedAt).to.equal("2026-11-06T02:33:28.640Z");
        expect(context.browser.version).to.equal("131.0.6778.85");
        expect(context.driver).to.deep.equal({
          name: "chromedriver",
          version: "131.0.6778.85",
        });
        expect(context.steps[0].startedAt).to.equal(
          "2026-11-06T02:33:28.645Z"
        );
      });

      it("should validate a context with no browser or driver", function () {
        const object = structuredClone(metadataReport);
        const context = object.specs[0].tests[0].contexts[0];
        delete context.browser;
        delete context.driver;
        context.steps = [{ runShell: "echo hi", startedAt: context.startedAt }];
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject an unknown environment platform", function () {
        const object = structuredClone(metadataReport);
        object.environment.platform = "plan9";
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("environment");
      });

      it("should reject an unknown environment field", function () {
        const object = structuredClone(metadataReport);
        object.environment.hostname = "build-07";
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("environment");
      });

      it("should reject a run startedAt that isn't an ISO 8601 date-time", function () {
        const object = structuredClone(metadataReport);
        object.startedAt = "yesterday";
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("startedAt");
      });

      it("should reject a driver without a name", function () {
        const object = structuredClone(metadataReport);
        object.specs[0].tests[0].contexts[0].driver = { version: "1.0" };
        const result = validate({ schemaKey: "report_v3", object });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("driver");
      });
    });
  });

  describe("transformToSchemaKey", function () {
    describe("same schema transformation", function () {
      it("should return object unchanged when currentSchema equals targetSchema", function () {
        const object = { goTo: { url: "https://example.com" } };

        const result = transformToSchemaKey({
          currentSchema: "step_v3",
          targetSchema: "step_v3",
          object,
        });

        expect(result).to.deep.equal(object);
      });
    });

    describe("incompatible schemas", function () {
      it("should throw error for incompatible schema transformation", function () {
        expect(() =>
          transformToSchemaKey({
            currentSchema: "config_v3",
            targetSchema: "step_v3",
            object: {},
          })
        ).to.throw("Can't transform from config_v3 to step_v3.");
      });
    });

    describe("step_v3 transformations", function () {
      it("should transform goTo_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "goTo_v2",
          targetSchema: "step_v3",
          object: {
            id: "test-id",
            description: "Test description",
            url: "https://example.com",
            origin: "https://example.com",
          },
        });

        expect(result.stepId).to.equal("test-id");
        expect(result.description).to.equal("Test description");
        expect(result.goTo.url).to.equal("https://example.com");
        expect(result.goTo.origin).to.equal("https://example.com");
      });

      it("should transform checkLink_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "checkLink_v2",
          targetSchema: "step_v3",
          object: {
            url: "https://example.com",
            statusCodes: [200, 201],
          },
        });

        expect(result.checkLink.url).to.equal("https://example.com");
        expect(result.checkLink.statusCodes).to.deep.equal([200, 201]);
      });

      it("should transform find_v2 with typeKeys to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "find_v2",
          targetSchema: "step_v3",
          object: {
            selector: "#input",
            matchText: "Hello",
            typeKeys: {
              keys: "World",
              delay: 50,
            },
          },
        });

        expect(result.find.selector).to.equal("#input");
        expect(result.find.elementText).to.equal("Hello");
        expect(result.find.type.keys).to.equal("World");
        expect(result.find.type.inputDelay).to.equal(50);
      });

      it("should transform find_v2 with setVariables to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "find_v2",
          targetSchema: "step_v3",
          object: {
            selector: "#input",
            setVariables: [{ name: "myVar", regex: ".*" }],
          },
        });

        expect(result.find.selector).to.equal("#input");
        expect(result.variables.myVar).to.equal('extract($$element.text, ".*")');
      });

      it("should transform httpRequest_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "httpRequest_v2",
          targetSchema: "step_v3",
          object: {
            method: "GET",
            url: "https://api.example.com",
            requestData: { key: "value" },
            requestHeaders: { "Content-Type": "application/json" },
            responseData: { expected: "response" },
            statusCodes: [200],
            maxVariation: 10,
            overwrite: "byVariation",
          },
        });

        expect(result.httpRequest.method).to.equal("get");
        expect(result.httpRequest.url).to.equal("https://api.example.com");
        expect(result.httpRequest.request.body).to.deep.equal({ key: "value" });
        expect(result.httpRequest.request.headers).to.deep.equal({ "Content-Type": "application/json" });
        expect(result.httpRequest.response.body).to.deep.equal({ expected: "response" });
        expect(result.httpRequest.maxVariation).to.equal(0.1); // Converted from 10/100
        expect(result.httpRequest.overwrite).to.equal("aboveVariation");
      });

      it("should transform httpRequest_v2 with envsFromResponseData to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "httpRequest_v2",
          targetSchema: "step_v3",
          object: {
            method: "GET",
            url: "https://api.example.com",
            envsFromResponseData: [{ name: "token", jqFilter: ".data.token" }],
          },
        });

        expect(result.variables.token).to.equal('jq($$response.body, ".data.token")');
      });

      it("should transform runShell_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "runShell_v2",
          targetSchema: "step_v3",
          object: {
            command: "echo",
            args: ["hello"],
            workingDirectory: "/tmp",
            exitCodes: [0],
            output: "Hello",
            maxVariation: 5,
          },
        });

        expect(result.runShell.command).to.equal("echo");
        expect(result.runShell.args).to.deep.equal(["hello"]);
        expect(result.runShell.workingDirectory).to.equal("/tmp");
        expect(result.runShell.exitCodes).to.deep.equal([0]);
        expect(result.runShell.stdio).to.equal("Hello");
        expect(result.runShell.maxVariation).to.equal(0.05);
      });

      it("should transform runShell_v2 with overwrite byVariation to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "runShell_v2",
          targetSchema: "step_v3",
          object: {
            command: "echo",
            overwrite: "byVariation",
          },
        });

        expect(result.runShell.command).to.equal("echo");
        expect(result.runShell.overwrite).to.equal("aboveVariation");
      });

      it("should transform runShell_v2 with setVariables to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "runShell_v2",
          targetSchema: "step_v3",
          object: {
            command: "echo",
            setVariables: [{ name: "output", regex: "(.*)" }],
          },
        });

        expect(result.variables.output).to.equal('extract($$stdio.stdout, "(.*)")');
      });

      it("should transform runCode_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "runCode_v2",
          targetSchema: "step_v3",
          object: {
            language: "javascript",
            code: "console.log('hello');",
          },
        });

        expect(result.runCode).to.exist;
        expect(result.runCode.language).to.equal("javascript");
        expect(result.runCode.code).to.equal("console.log('hello');");
      });

      it("should transform runCode_v2 with overwrite byVariation to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "runCode_v2",
          targetSchema: "step_v3",
          object: {
            language: "javascript",
            code: "console.log('hello');",
            overwrite: "byVariation",
          },
        });

        expect(result.runCode).to.exist;
        expect(result.runCode.overwrite).to.equal("aboveVariation");
      });

      it("should transform runCode_v2 with setVariables to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "runCode_v2",
          targetSchema: "step_v3",
          object: {
            language: "javascript",
            code: "console.log('hello');",
            setVariables: [
              {
                name: "OUTPUT",
                regex: "hello"
              }
            ]
          },
        });

        expect(result.runCode).to.exist;
        expect(result.variables).to.exist;
        expect(result.variables.OUTPUT).to.equal('extract($$stdio.stdout, "hello")');
      });

      it("should transform setVariables_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "setVariables_v2",
          targetSchema: "step_v3",
          object: {
            path: "./vars.json",
          },
        });

        expect(result.loadVariables).to.equal("./vars.json");
      });

      it("should transform typeKeys_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "typeKeys_v2",
          targetSchema: "step_v3",
          object: {
            keys: "Hello World",
            delay: 100,
          },
        });

        expect(result.type.keys).to.equal("Hello World");
        expect(result.type.inputDelay).to.equal(100);
      });

      it("should transform saveScreenshot_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "saveScreenshot_v2",
          targetSchema: "step_v3",
          object: {
            path: "screenshot.png",
            directory: "./screenshots",
            maxVariation: 5,
            overwrite: "byVariation",
          },
        });

        expect(result.screenshot.path).to.equal("screenshot.png");
        expect(result.screenshot.directory).to.equal("./screenshots");
        expect(result.screenshot.maxVariation).to.equal(0.05);
        expect(result.screenshot.overwrite).to.equal("aboveVariation");
      });

      it("should transform saveScreenshot_v2 with non-byVariation overwrite to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "saveScreenshot_v2",
          targetSchema: "step_v3",
          object: {
            path: "screenshot.png",
            overwrite: "true",
          },
        });

        expect(result.screenshot.path).to.equal("screenshot.png");
        expect(result.screenshot.overwrite).to.equal("true");
      });

      it("should transform startRecording_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "startRecording_v2",
          targetSchema: "step_v3",
          object: {
            path: "recording.webm",
            directory: "./recordings",
            overwrite: "true",
          },
        });

        expect(result.record.path).to.equal("recording.webm");
        expect(result.record.directory).to.equal("./recordings");
        expect(result.record.overwrite).to.equal("true");
      });

      it("should transform stopRecording_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "stopRecording_v2",
          targetSchema: "step_v3",
          object: {},
        });

        expect(result.stopRecord).to.equal(true);
      });

      it("should transform wait_v2 to step_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "wait_v2",
          targetSchema: "step_v3",
          object: { duration: 1000 },
        });
        expect(result.wait).to.equal(1000);

        const result2 = transformToSchemaKey({
          currentSchema: "wait_v2",
          targetSchema: "step_v3",
          object: {},
        });
        expect(result2.wait).to.equal(5000);

      });
    });

    describe("config_v3 transformations", function () {
      it("should keep a v2 .json output as the results file", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: { input: ".", output: "./results.json", logLevel: "info" },
        });
        expect(result.output).to.equal("./results.json");
        // The schema's default.
        expect(result.outputDir).to.equal(".");
      });

      it("should leave output unset without a v2 output", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: { input: ".", logLevel: "info" },
        });
        expect(result.output).to.equal(undefined);
        expect(result.outputDir).to.equal(".");
      });

      it("should transform config_v2 to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            envVariables: "./env.json",
            runTests: {
              input: "./docs",
              output: "./results",
              recursive: true,
              detectSteps: true,
              setup: "./setup.js",
              cleanup: "./cleanup.js",
            },
            logLevel: "info",
          },
        });

        expect(result.loadVariables).to.equal("./env.json");
        expect(result.input).to.equal("./docs");
        expect(result.outputDir).to.equal("./results");
        expect(result.recursive).to.equal(true);
        expect(result.detectSteps).to.equal(true);
        expect(result.beforeAll).to.equal("./setup.js");
        expect(result).to.not.have.property("beforeAny");
        expect(result.afterAll).to.equal("./cleanup.js");
      });

      it("should transform config_v2 with top-level input to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            input: "./docs",
            output: "./results",
            recursive: true,
          },
        });

        expect(result.input).to.equal("./docs");
        expect(result.outputDir).to.equal("./results");
        expect(result.recursive).to.equal(true);
      });

      it("should transform config_v2 with contexts to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
              contexts: [
                {
                  platforms: ["linux"],
                  app: {
                    name: "chrome",
                    options: {
                      headless: true,
                      width: 1920,
                      height: 1080,
                    },
                  },
                },
              ],
            },
          },
        });

        expect(result.runOn).to.be.an("array");
        expect(result.runOn[0].platforms).to.deep.equal(["linux"]);
        expect(result.runOn[0].browsers[0].name).to.equal("chrome");
        expect(result.runOn[0].browsers[0].headless).to.equal(true);
      });
    });

    describe("context_v3 browserFallback", function () {
      it("should validate a context_v3 object with each browserFallback mode", function () {
        for (const browserFallback of ["auto", "explicit", "off"]) {
          const result = validate({
            schemaKey: "context_v3",
            object: { platforms: ["linux"], browsers: ["firefox"], browserFallback },
          });
          expect(result.valid, `browserFallback: ${browserFallback}`).to.be.true;
          expect(result.object.browserFallback).to.equal(browserFallback);
        }
      });

      it("should reject a context_v3 object whose browserFallback is not a known mode", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: ["linux"], browserFallback: "sometimes" },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
        expect(result.errors).to.include("browserFallback");
      });
    });

    describe("context_v3 retries", function () {
      it("should validate a context_v3 object with a retries override (including 0)", function () {
        for (const retries of [0, 1, 3]) {
          const result = validate({
            schemaKey: "context_v3",
            object: { platforms: ["linux"], retries },
          });
          expect(result.valid, `retries: ${retries}`).to.be.true;
          expect(result.object.retries).to.equal(retries);
        }
      });

      it("should NOT inject a default retries at the context level (inherits config when omitted)", function () {
        // Only the config-level field defaults to 1; a context override must stay
        // undefined when unset so resolveRetryPolicy falls through to config.
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: ["linux"] },
        });
        expect(result.valid).to.be.true;
        expect(result.object.retries).to.equal(undefined);
      });

      it("should reject a context_v3 object whose retries is negative or non-integer", function () {
        for (const retries of [-1, 11, 1.5, "two"]) {
          const result = validate({
            schemaKey: "context_v3",
            object: { platforms: ["linux"], retries },
          });
          expect(result.valid, `retries: ${retries}`).to.be.false;
          expect(result.errors).to.include("retries");
        }
      });
    });

    describe("context_v3 requires", function () {
      it("should validate a context_v3 object with a string requirement", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: ["linux"], requires: "node" },
        });
        expect(result.valid).to.be.true;
        expect(result.object.requires).to.equal("node");
      });

      it("should validate a context_v3 object with an array of requirements", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: ["linux"], requires: ["node", "ffmpeg"] },
        });
        expect(result.valid).to.be.true;
        expect(result.object.requires).to.deep.equal(["node", "ffmpeg"]);
      });

      it("should validate a context_v3 object with a full requires object", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: {
            platforms: ["windows", "mac", "linux"],
            requires: {
              commands: ["node", "ffmpeg"],
              files: ["$HOME/.config/app.toml"],
              env: ["API_TOKEN"],
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.object.requires.commands).to.deep.equal(["node", "ffmpeg"]);
        expect(result.object.requires.files).to.deep.equal(["$HOME/.config/app.toml"]);
        expect(result.object.requires.env).to.deep.equal(["API_TOKEN"]);
      });

      it("should validate a requires object with a single category", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: { env: ["ANTHROPIC_API_KEY"] } },
        });
        expect(result.valid).to.be.true;
      });

      it("should reject an empty or whitespace-only requires string", function () {
        for (const requires of ["", "   "]) {
          const result = validate({
            schemaKey: "context_v3",
            object: { requires },
          });
          expect(result.valid, `requires: ${JSON.stringify(requires)}`).to.be
            .false;
        }
      });

      it("should reject an empty requires array", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: [] },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a requires array with an empty entry", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: ["node", " "] },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject an empty requires object", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: {} },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a requires object with unknown categories", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: { binaries: ["node"] } },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a requires object whose category is not an array of strings", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: { commands: "node" } },
        });
        expect(result.valid).to.be.false;
      });

      it("should coerce a numeric requires value to a string (validator-wide coerceTypes policy)", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { requires: 42 },
        });
        expect(result.valid).to.be.true;
        expect(result.object.requires).to.equal("42");
      });
    });

    describe("context_v3 transformations", function () {
      it("should transform context_v2 to context_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "context_v2",
          targetSchema: "context_v3",
          object: {
            platforms: ["linux", "windows"],
            app: {
              name: "chrome",
              options: {
                headless: true,
                width: 1920,
                height: 1080,
                viewport_width: 1280,
                viewport_height: 720,
              },
            },
          },
        });

        expect(result.platforms).to.deep.equal(["linux", "windows"]);
        expect(result.browsers[0].name).to.equal("chrome");
        expect(result.browsers[0].headless).to.equal(true);
        expect(result.browsers[0].window.width).to.equal(1920);
        expect(result.browsers[0].window.height).to.equal(1080);
        expect(result.browsers[0].viewport.width).to.equal(1280);
        expect(result.browsers[0].viewport.height).to.equal(720);
      });

      it("should transform edge browser to chrome in context_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "context_v2",
          targetSchema: "context_v3",
          object: {
            app: {
              name: "edge",
            },
          },
        });

        expect(result.browsers[0].name).to.equal("chrome");
      });
    });

    describe("openApi_v3 transformations", function () {
      it("should transform openApi_v2 to openApi_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "openApi_v2",
          targetSchema: "openApi_v3",
          object: {
            name: "My API",
            descriptionPath: "./openapi.json",
            requestHeaders: { Authorization: "Bearer token" },
          },
        });

        expect(result.name).to.equal("My API");
        expect(result.descriptionPath).to.equal("./openapi.json");
        expect(result.headers).to.deep.equal({ Authorization: "Bearer token" });
      });
    });

    describe("spec_v3 transformations", function () {
      it("should transform spec_v2 to spec_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "spec_v2",
          targetSchema: "spec_v3",
          object: {
            id: "test-spec",
            description: "Test specification",
            file: "./test.md",
            tests: [
              {
                id: "test-1",
                steps: [{ action: "goTo", url: "https://example.com" }],
              },
            ],
          },
        });

        expect(result.specId).to.equal("test-spec");
        expect(result.description).to.equal("Test specification");
        expect(result.contentPath).to.equal("./test.md");
        expect(result.tests).to.be.an("array");
      });

      // Detection stamps a path-derived specId on a spec file without one, so
      // every machine gives the file the same ID, which `--shard` sorts and
      // keys by. A file with v2-shaped tests is upgraded through spec_v2; the
      // upgrade must keep that specId, not swap in spec_v2's random `id`.
      it("keeps a spec's specId when validate upgrades its v2 tests", function () {
        const object = () => ({
          specId: "test/process/runShell_pipes.spec.json",
          contentPath: "test/process/runShell_pipes.spec.json",
          tests: [
            {
              contexts: [{ app: { name: "firefox" }, platforms: ["linux"] }],
              steps: [{ action: "runShell", command: "echo dev", output: "dev" }],
            },
          ],
        });
        for (const addDefaults of [false, true]) {
          const result = validate({ schemaKey: "spec_v3", object: object(), addDefaults });
          expect(result.valid).to.equal(true);
          expect(result.object.specId).to.equal("test/process/runShell_pipes.spec.json");
        }
      });
    });

    describe("test_v3 transformations", function () {
      it("should transform test_v2 to test_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "test_v2",
          targetSchema: "test_v3",
          object: {
            id: "test-1",
            description: "Test description",
            file: "./test.md",
            detectSteps: true,
            setup: "./setup.js",
            cleanup: "./cleanup.js",
            steps: [{ action: "goTo", url: "https://example.com" }],
          },
        });

        expect(result.testId).to.equal("test-1");
        expect(result.description).to.equal("Test description");
        expect(result.contentPath).to.equal("./test.md");
        expect(result.detectSteps).to.equal(true);
        expect(result.before).to.equal("./setup.js");
        expect(result.after).to.equal("./cleanup.js");
        expect(result.steps[0].goTo.url).to.equal("https://example.com");
      });

      it("should transform test_v2 with contexts to test_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "test_v2",
          targetSchema: "test_v3",
          object: {
            id: "test-1",
            steps: [{ action: "goTo", url: "https://example.com" }],
            contexts: [
              {
                platforms: ["linux"],
                app: { name: "firefox" },
              },
            ],
          },
        });

        expect(result.runOn).to.be.an("array");
        expect(result.runOn[0].platforms).to.deep.equal(["linux"]);
        expect(result.runOn[0].browsers[0].name).to.equal("firefox");
      });

      it("should transform test_v2 with openApi to test_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "test_v2",
          targetSchema: "test_v3",
          object: {
            id: "test-1",
            steps: [{ action: "goTo", url: "https://example.com" }],
            openApi: [
              {
                name: "API",
                descriptionPath: "./openapi.json",
              },
            ],
          },
        });

        expect(result.openApi).to.be.an("array");
        expect(result.openApi[0].name).to.equal("API");
      });
    });

    describe("config_v3 rst fileType", function () {
      it("accepts rst as a predefined fileType and as an extends base, and defaults to it", function () {
        for (const fileTypes of [["rst"], [{ extends: "rst", extensions: ["txt"] }]]) {
          const result = validate({ schemaKey: "config_v3", object: { fileTypes } });
          expect(result.valid, result.errors).to.be.true;
        }
        const defaults = validate({ schemaKey: "config_v3", object: {} });
        expect(defaults.object.fileTypes).to.deep.equal(["markdown", "asciidoc", "html", "dita", "rst", "gherkin"]);
      });

      it("rejects restructuredtext as a predefined fileType or extends base", function () {
        for (const fileTypes of [["restructuredtext"], [{ extends: "restructuredtext", extensions: ["txt"] }]]) {
          expect(validate({ schemaKey: "config_v3", object: { fileTypes } }).valid).to.be.false;
        }
      });
    });

    describe("config_v3 gherkin fileType", function () {
      it("accepts gherkin as a predefined fileType and as an extends base", function () {
        for (const fileTypes of [["gherkin"], [{ extends: "gherkin", extensions: ["story"] }]]) {
          const result = validate({ schemaKey: "config_v3", object: { fileTypes } });
          expect(result.valid, result.errors).to.be.true;
        }
      });

      it("rejects cucumber as a predefined fileType or extends base", function () {
        for (const fileTypes of [["cucumber"], [{ extends: "cucumber", extensions: ["story"] }]]) {
          expect(validate({ schemaKey: "config_v3", object: { fileTypes } }).valid).to.be.false;
        }
      });
    });

    describe("config_v3 fileTypes transformations", function () {
      it("should transform config_v2 with fileTypes to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
            },
            fileTypes: [
              {
                name: "markdown",
                extensions: [".md", ".markdown"],
                testStartStatementOpen: "<!--",
                testStartStatementClose: "-->",
                testEndStatement: "<!-- end -->",
                testIgnoreStatement: "<!-- ignore -->",
                stepStatementOpen: "<!-- step:",
                stepStatementClose: "-->",
              },
            ],
          },
        });

        expect(result.fileTypes).to.be.an("array");
        expect(result.fileTypes[0].name).to.equal("markdown");
        expect(result.fileTypes[0].extensions).to.deep.equal(["md", "markdown"]);
        expect(result.fileTypes[0].inlineStatements.testStart).to.include("<!--");
        expect(result.fileTypes[0].inlineStatements.testEnd).to.include("end");
      });

      it("should transform config_v2 fileTypes with markup to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
            },
            fileTypes: [
              {
                name: "markdown",
                extensions: [".md"],
                testStartStatementOpen: "<!--",
                testStartStatementClose: "-->",
                testEndStatement: "<!-- end -->",
                testIgnoreStatement: "<!-- ignore -->",
                stepStatementOpen: "<!-- step:",
                stepStatementClose: "-->",
                markup: [
                  {
                    name: "link",
                    regex: "\\[(.+?)\\]\\((.+?)\\)",
                  },
                ],
              },
            ],
          },
        });

        expect(result.fileTypes[0].markup).to.be.an("array");
        expect(result.fileTypes[0].markup[0].name).to.equal("link");
        expect(result.fileTypes[0].markup[0].regex).to.include("\\[");
      });

      it("should transform config_v2 fileTypes markup with string actions to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
            },
            fileTypes: [
              {
                name: "markdown",
                extensions: [".md"],
                testStartStatementOpen: "<!--",
                testStartStatementClose: "-->",
                testEndStatement: "<!-- end -->",
                testIgnoreStatement: "<!-- ignore -->",
                stepStatementOpen: "<!-- step:",
                stepStatementClose: "-->",
                markup: [
                  {
                    name: "link",
                    regex: "\\[(.+?)\\]\\((.+?)\\)",
                    actions: ["checkLink"],
                  },
                ],
              },
            ],
          },
        });

        expect(result.fileTypes[0].markup[0].actions).to.deep.equal(["checkLink"]);
      });

      it("should transform config_v2 fileTypes markup with object actions to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
            },
            fileTypes: [
              {
                name: "markdown",
                extensions: [".md"],
                testStartStatementOpen: "<!--",
                testStartStatementClose: "-->",
                testEndStatement: "<!-- end -->",
                testIgnoreStatement: "<!-- ignore -->",
                stepStatementOpen: "<!-- step:",
                stepStatementClose: "-->",
                markup: [
                  {
                    name: "link",
                    regex: "\\[(.+?)\\]\\((.+?)\\)",
                    actions: [
                      {
                        action: "goTo",
                        url: "https://example.com",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        });

        expect(result.fileTypes[0].markup[0].actions[0].goTo.url).to.equal("https://example.com");
      });

      it("should transform config_v2 fileTypes markup with action params to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
            },
            fileTypes: [
              {
                name: "markdown",
                extensions: [".md"],
                testStartStatementOpen: "<!--",
                testStartStatementClose: "-->",
                testEndStatement: "<!-- end -->",
                testIgnoreStatement: "<!-- ignore -->",
                stepStatementOpen: "<!-- step:",
                stepStatementClose: "-->",
                markup: [
                  {
                    name: "link",
                    regex: "\\[(.+?)\\]\\((.+?)\\)",
                    actions: [
                      {
                        name: "goTo",
                        params: {
                          url: "https://example.com",
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          },
        });

        expect(result.fileTypes[0].markup[0].actions[0].goTo.url).to.equal("https://example.com");
      });

      it("should transform config_v2 with openApi integrations to config_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "config_v2",
          targetSchema: "config_v3",
          object: {
            runTests: {
              input: "./docs",
            },
            integrations: {
              openApi: [
                {
                  name: "My API",
                  descriptionPath: "./openapi.json",
                  requestHeaders: { "X-API-Key": "test" },
                },
              ],
            },
          },
        });

        expect(result.integrations.openApi).to.be.an("array");
        expect(result.integrations.openApi[0].name).to.equal("My API");
        expect(result.integrations.openApi[0].headers).to.deep.equal({ "X-API-Key": "test" });
      });
    });

    describe("spec_v3 with nested transformations", function () {
      it("should transform spec_v2 with contexts to spec_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "spec_v2",
          targetSchema: "spec_v3",
          object: {
            id: "test-spec",
            tests: [
              {
                id: "test-1",
                steps: [{ action: "goTo", url: "https://example.com" }],
              },
            ],
            contexts: [
              {
                platforms: ["windows"],
                app: { name: "chrome" },
              },
            ],
          },
        });

        expect(result.runOn).to.be.an("array");
        expect(result.runOn[0].platforms).to.deep.equal(["windows"]);
      });

      it("should transform spec_v2 with openApi to spec_v3", function () {
        const result = transformToSchemaKey({
          currentSchema: "spec_v2",
          targetSchema: "spec_v3",
          object: {
            id: "test-spec",
            tests: [
              {
                id: "test-1",
                steps: [{ action: "goTo", url: "https://example.com" }],
              },
            ],
            openApi: [
              {
                name: "API",
                descriptionPath: "./api.json",
              },
            ],
          },
        });

        expect(result.openApi).to.be.an("array");
        expect(result.openApi[0].name).to.equal("API");
      });
    });

    describe("httpRequest_v2 with openApi", function () {
      it("should transform httpRequest_v2 with openApi to step_v3", function () {
        // httpRequest_v3 requires operationId in openApi (not just descriptionPath)
        const result = transformToSchemaKey({
          currentSchema: "httpRequest_v2",
          targetSchema: "step_v3",
          object: {
            method: "GET",
            url: "https://api.example.com",
            openApi: {
              name: "API",
              descriptionPath: "./openapi.json",
              operationId: "getUserById",
              requestHeaders: { Authorization: "Bearer token" },
            },
          },
        });

        expect(result.httpRequest.openApi.name).to.equal("API");
        expect(result.httpRequest.openApi.operationId).to.equal("getUserById");
        expect(result.httpRequest.openApi.headers).to.deep.equal({ Authorization: "Bearer token" });
      });
    });

    describe("error handling", function () {
      it("should throw error when transformation results in invalid object", function () {
        // This should fail because the transformed object won't be valid
        expect(() =>
          transformToSchemaKey({
            currentSchema: "goTo_v2",
            targetSchema: "step_v3",
            object: {
              // Missing required url property
            },
          })
        ).to.throw(/Failed to transform object to step/);
      });

      it("should throw error when openApi_v2 to openApi_v3 transformation results in invalid object", function () {
        // Create an object with an additional property that will fail openApi_v2 validation
        // (additionalProperties: false), and also fail openApi_v3 validation (no descriptionPath or operationId)
        expect(() =>
          transformToSchemaKey({
            currentSchema: "openApi_v2",
            targetSchema: "openApi_v3",
            object: {
              name: "Test API",
              invalidProperty: "this should not exist",
            },
          })
        ).to.throw(/Invalid object/);
      });

      it("should throw error when spec_v2 to spec_v3 transformation results in invalid object", function () {
        expect(() =>
          transformToSchemaKey({
            currentSchema: "spec_v2",
            targetSchema: "spec_v3",
            object: {
              // Create an invalid spec by having invalid nested data
              id: "test-spec",
              contexts: [
                {
                  // Invalid context - browsers array requires valid browser objects
                  app: { name: "invalid_browser_name" }
                }
              ]
            },
          })
        ).to.throw(/Invalid object/);
      });

      it("should throw error when test_v2 to test_v3 transformation results in invalid object", function () {
        expect(() =>
          transformToSchemaKey({
            currentSchema: "test_v2",
            targetSchema: "test_v3",
            object: {
              id: "test-id",
              // Create an invalid test via invalid nested context
              contexts: [
                {
                  // Invalid context - app.name must be a valid browser
                  app: { name: "invalid_browser_name_xyz" }
                }
              ]
            },
          })
        ).to.throw(/Invalid object/);
      });
    });

    // ADR 01169: beforeAll replaces beforeAny, which stays as a deprecated alias.
    describe("beforeAll", function () {
      for (const value of ["setup.spec.json", ["a.spec.json", "b.spec.json"]]) {
        it(`accepts beforeAll: ${JSON.stringify(value)}`, function () {
          const result = validate({ schemaKey: "config_v3", object: { beforeAll: value }, addDefaults: false });
          expect(result.valid, result.errors).to.be.true;
        });
      }

      it("rejects a beforeAll that isn't a string or an array of strings", function () {
        const result = validate({ schemaKey: "config_v3", object: { beforeAll: { path: "a.spec.json" } }, addDefaults: false });
        expect(result.valid).to.be.false;
      });

      it("keeps beforeAny as a deprecated alias", function () {
        const result = validate({ schemaKey: "config_v3", object: { beforeAny: "setup.spec.json" }, addDefaults: false });
        expect(result.valid, result.errors).to.be.true;
        const property = schemas.config_v3.properties.beforeAny;
        expect(property.deprecated).to.equal(true);
        expect(property.description).to.equal("Deprecated: use `beforeAll`.");
      });

      it("rejects a config that sets both beforeAll and beforeAny", function () {
        for (const addDefaults of [true, false]) {
          const result = validate({
            schemaKey: "config_v3",
            object: { beforeAll: "a.spec.json", beforeAny: "b.spec.json" },
            addDefaults,
          });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("set `beforeAll` or `beforeAny`, not both.");
        }
      });
    });

    // ADR 01168: each scope accepts only the routing actions the runner performs there.
    describe("routing scopes", function () {
      const step = (handler) => ({ goTo: { url: "https://example.com" }, onFail: [handler] });
      const test = (handler) => ({ steps: [{ runShell: "echo hi" }], onFail: [handler] });
      const check = (schemaKey, object) => validate({ schemaKey, object, addDefaults: false });

      for (const handler of [{ continue: true }, { stop: "test" }, { retry: { limit: 1 } }, { goToStep: "s" }]) {
        it(`accepts ${JSON.stringify(handler)} on a step`, function () {
          const result = check("step_v3", step(handler));
          expect(result.valid, result.errors).to.be.true;
        });
      }

      // retry re-runs a step whose own action returned SKIPPED.
      for (const handler of [{ continue: true }, { stop: "test" }, { retry: { limit: 1 } }, { goToStep: "s" }]) {
        it(`accepts ${JSON.stringify(handler)} in a step's onSkip`, function () {
          const result = check("step_v3", { goTo: { url: "https://example.com" }, onSkip: [handler] });
          expect(result.valid, result.errors).to.be.true;
        });
      }

      for (const handler of [{ continue: true }, { stop: "test" }, { stop: "spec" }, { goToTest: "t" }]) {
        it(`accepts ${JSON.stringify(handler)} on a test`, function () {
          const result = check("test_v3", test(handler));
          expect(result.valid, result.errors).to.be.true;
        });
      }

      it("accepts stop: spec in a test's onPass", function () {
        const result = check("test_v3", { steps: [{ runShell: "echo hi" }], onPass: [{ stop: "spec" }] });
        expect(result.valid, result.errors).to.be.true;
      });

      for (const value of ["spec", "run"]) {
        it(`rejects stop: ${value} on a step`, function () {
          const result = check("step_v3", step({ stop: value }));
          expect(result.valid).to.be.false;
          expect(result.errors).to.match(/\/onFail\/0\/stop must be equal to one of the allowed values/);
          expect(result.errors).to.include('"allowedValues":["test"]');
        });
      }

      it("rejects goToTest on a step as an unknown key", function () {
        const result = check("step_v3", step({ goToTest: "t" }));
        expect(result.valid).to.be.false;
        expect(result.errors).to.include('"additionalProperty":"goToTest"');
      });

      it("rejects stop: run on a test", function () {
        const result = check("test_v3", test({ stop: "run" }));
        expect(result.valid).to.be.false;
        expect(result.errors).to.match(/\/onFail\/0\/stop must be equal to one of the allowed values/);
        expect(result.errors).to.include('"allowedValues":["test","spec"]');
      });

      for (const [key, value] of [["retry", { limit: 1 }], ["goToStep", "s"]]) {
        it(`rejects ${key} on a test as an unknown key`, function () {
          const result = check("test_v3", test({ [key]: value }));
          expect(result.valid).to.be.false;
          expect(result.errors).to.include(`"additionalProperty":"${key}"`);
        });
      }

      it("names the full path when a spec's step stops the run", function () {
        const result = check("spec_v3", { tests: [{ steps: [step({ stop: "run" })] }] });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("/tests/0/steps/0/onFail/0/stop");
      });
    });

    describe("dynamic routing (Phase 1 schema foundation)", function () {
      // Positive cases — must validate.
      it("validates a step with onFail conditional goToStep + unconditional stop", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [
              { if: "$$platform == windows", goToStep: "x" },
              { stop: "test" },
            ],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with onPass continue:true", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onPass: [{ continue: true }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with onFail retry (full) and a retry with only limit", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [
              { retry: { limit: 3, delay: 1000, backoff: "exponential" } },
              { retry: { limit: 1 } },
            ],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with onWarning and onSkip arrays", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onWarning: [{ continue: true }],
            onSkip: [{ goToStep: "next-step" }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with if as a string", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: "$$platform == linux",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with if as an array (logical AND)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: ["a", "b"],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with assertions as a string", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            assertions: "$$outputs.exitCode == 0",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a step with assertions as an array", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            assertions: ["$$outputs.exitCode == 0", "$$outputs.x == 1"],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a test with onFail and if", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            steps: [{ goTo: { url: "https://example.com" } }],
            onFail: [{ stop: "spec" }],
            if: "$$platform == mac",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates a spec with if", function () {
        const result = validate({
          schemaKey: "spec_v3",
          object: {
            tests: [{ steps: [{ goTo: { url: "https://example.com" } }] }],
            if: "$$platform == linux",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      // Negative cases — must reject.
      it("rejects a routing entry with two action keys", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ continue: true, stop: "test" }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects a routing entry with an unknown key", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ foo: true }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects a routing entry with no action key (if only)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ if: "x" }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects goToStep empty string", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ goToStep: "" }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects goToTest whitespace-only string", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            steps: [{ goTo: { url: "https://example.com" } }],
            onFail: [{ goToTest: "   " }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects stop with an invalid enum value", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ stop: "galaxy" }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects retry with limit:0", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 0 } }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects retry with limit:-1", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: -1 } }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects retry with limit:1.5", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 1.5 } }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("validates retry with delay:0", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 1, delay: 0 } }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates retry with limit:100 (boundary)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 100 } }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("rejects retry with limit:101 (over maximum)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 101 } }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("accepts a step result carrying the system-populated attempts field", function () {
        // `attempts` is a result-only, documented step field (like
        // `autoScreenshotPath`). The top-level step schema is permissive (anyOf,
        // no top-level additionalProperties), so this asserts the field is
        // accepted on a result object — its purpose is schema documentation +
        // generated types, not a runtime constraint.
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com" }, attempts: 2 },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("accepts a step result carrying the system-populated visit field", function () {
        // `visit` is a result-only, documented step field (like `attempts`) set
        // when a routing goToStep re-ran the step. Asserts the field is accepted
        // on a result object.
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com" }, visit: 2 },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates retry with delay at the maximum (3600000)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 1, delay: 3600000 } }],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("rejects retry with delay above the maximum (3600001)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: { limit: 1, delay: 3600001 } }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects continue:false in a routing entry", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ continue: false }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects a retry entry with no limit", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            onFail: [{ retry: {} }],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects if:null (non-coercible to string)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: null,
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects if as an object (non-coercible to string)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: {},
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects if as an empty array (minItems)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: [],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects if as an array with an empty-string item (pattern)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: [""],
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects if as an array with a whitespace-only item (pattern)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: ["  "],
          },
        });
        expect(result.valid).to.be.false;
      });

      // Level-scoping: test_v3 sets additionalProperties:false, so assertions
      // (a step-level field) is not allowed at the test level.
      it("rejects test-level assertions (not a test field)", function () {
        const result = validate({
          schemaKey: "test_v3",
          object: {
            testId: "t",
            assertions: "$$outputs.exitCode == 0",
            steps: [{ goTo: { url: "https://example.com" } }],
          },
        });
        expect(result.valid).to.be.false;
      });

      // Coercion-by-design regression guards (bug fix): bare numbers/booleans
      // coerce to strings under the global coerceTypes:true, so string-looking
      // conditions like "123"/"0"/"true"/"1.5" must validate, not reject.
      it("validates if as a numeric-looking string", function () {
        for (const v of ["123", "0", "true", "1.5"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              goTo: { url: "https://example.com" },
              if: v,
            },
          });
          expect(result.valid, `${v}: ${result.errors}`).to.be.true;
        }
      });

      it("validates if:123 (coerced to string by design)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: 123,
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates if:true (coerced to string by design)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            if: true,
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("validates assertions as a numeric-looking string", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            assertions: "0",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });
    });

    // Phase 4a.1: articulated assertion records emitted by the runner into the
    // step result. A reusable `assertion_v3` record shape, plus step_v3 now
    // accepting an array of those records under `assertions` (the report shape),
    // while still accepting the custom-input condition string|string[].
    describe("assertion records (Phase 4a.1)", function () {
      it("validates a minimal assertion record", function () {
        const result = validate({
          schemaKey: "assertion_v3",
          object: {
            statement: "exitCode in [0]",
            source: "implicit",
            result: "PASS",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      // ADR 01184: the runner never wrote these, so the record doesn't declare them.
      for (const [key, value] of [
        ["expected", [0]],
        ["actual", 0],
        ["description", "Returned exit code 0."],
      ]) {
        it(`rejects an assertion record with ${key}`, function () {
          const result = validate({
            schemaKey: "assertion_v3",
            object: { statement: "exitCode in [0]", source: "implicit", result: "PASS", [key]: value },
          });
          expect(result.valid).to.be.false;
        });
      }

      it("validates a check marked unavailable, and only as true (ADR 01312)", function () {
        const record = { statement: "$$outputs.stdioMatches == true", source: "implicit", result: "SKIPPED" };
        expect(validate({ schemaKey: "assertion_v3", object: { ...record, unavailable: true } }).valid).to.be.true;
        expect(validate({ schemaKey: "assertion_v3", object: { ...record, unavailable: false } }).valid).to.be.false;
      });

      it("rejects an assertion record missing required result", function () {
        const result = validate({
          schemaKey: "assertion_v3",
          object: {
            statement: "value matches",
            source: "custom",
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects an assertion record with an unknown result", function () {
        const result = validate({
          schemaKey: "assertion_v3",
          object: {
            statement: "exitCode in [0]",
            source: "implicit",
            result: "BOGUS",
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects an assertion record with an unknown source", function () {
        const result = validate({
          schemaKey: "assertion_v3",
          object: {
            statement: "exitCode in [0]",
            source: "runner",
            result: "PASS",
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects an assertion record missing required statement", function () {
        const result = validate({
          schemaKey: "assertion_v3",
          object: {
            source: "implicit",
            result: "PASS",
          },
        });
        expect(result.valid).to.be.false;
      });

      it("rejects an assertion record with additional properties", function () {
        const result = validate({
          schemaKey: "assertion_v3",
          object: {
            statement: "exitCode in [0]",
            source: "implicit",
            result: "PASS",
            severity: "fail",
          },
        });
        expect(result.valid).to.be.false;
      });

      it("validates step_v3 assertions as an array of records (report shape)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: { command: "echo hi" },
            assertions: [
              {
                statement: "exitCode in [0]",
                source: "implicit",
                result: "PASS",
              },
            ],
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("still validates step_v3 assertions as a condition string (custom input)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com" },
            assertions: "$$outputs.exitCode == 0",
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("rejects step_v3 assertions as an array of malformed records", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: { command: "echo hi" },
            assertions: [{ source: "implicit", result: "PASS" }],
          },
        });
        expect(result.valid).to.be.false;
      });
    });

    describe("background processes (runShell/runCode) and closeSurface", function () {
      it("should validate a background runShell with a port condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "docker run -p 5432:5432 postgres",
              background: { name: "db", waitUntil: { port: 5432 } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runShell with a stdio condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: {
                name: "srv",
                waitUntil: { stdio: "/ready to accept/" },
              },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runShell with an httpGet condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: {
                name: "web",
                waitUntil: { httpGet: "http://localhost:8080" },
              },
              timeout: 30000,
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runShell with a delayMs condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", waitUntil: { delayMs: 2000 } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate multiple waitUntil conditions combined", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: {
                name: "srv",
                waitUntil: {
                  port: 5432,
                  stdio: "/ready/",
                  httpGet: "http://localhost:8080/health",
                  delayMs: 1000,
                },
              },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background with no waitUntil (ready on spawn)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv" },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runCode with a port condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "javascript",
              code: "require('http').createServer((q,r)=>r.end('ok')).listen(8088)",
              background: { name: "api", waitUntil: { port: 8088 } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runShell with tty:true", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "claude",
              background: { name: "x", tty: true },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runShell with tty:false", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "node -i",
              background: { name: "x", tty: false },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runShell with tty + waitUntil", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "claude",
              background: { name: "x", tty: true, waitUntil: { stdio: "/r/" } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject a background runShell with a non-boolean tty", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "claude",
              background: { name: "x", tty: "yes" },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      // The effective step fills the 120x30 size around what's authored (ADR 01167).
      for (const tty of [{}, { cols: 80 }, { cols: 80, rows: 24 }, { cols: 1000, rows: 1 }]) {
        it(`should validate a background runShell with tty ${JSON.stringify(tty)}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              runShell: { command: "my-tui", background: { name: "x", tty } },
            },
          });
          expect(result.valid, result.errors).to.be.true;
          expect(result.object.runShell.background.tty).to.deep.equal({ cols: 120, rows: 30, ...tty });
        });
      }

      for (const [tty, pattern] of [
        [{ cols: 0 }, /tty\/cols must be >= 1/],
        [{ cols: 1001 }, /tty\/cols must be <= 1000/],
        [{ rows: 0 }, /tty\/rows must be >= 1/],
        [{ cols: 80.5 }, /tty\/cols must be integer/],
        [{ width: 80 }, /must NOT have additional properties/],
      ]) {
        it(`should reject a background runShell with tty ${JSON.stringify(tty)}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              runShell: { command: "my-tui", background: { name: "x", tty } },
            },
          });
          expect(result.valid).to.be.false;
          expect(result.errors).to.match(pattern);
        });
      }

      it("should validate a background runCode with tty {cols, rows}", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "python",
              code: "print('hi')",
              background: { name: "x", tty: { cols: 80, rows: 24 } },
            },
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should validate a startSurface process with tty {cols, rows} and reject cols 0", function () {
        const ok = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { process: "my-tui", name: "x", tty: { cols: 100, rows: 40 } },
          },
        });
        expect(ok.valid, ok.errors).to.be.true;
        const bad = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { process: "my-tui", name: "x", tty: { cols: 0 } },
          },
        });
        expect(bad.valid).to.be.false;
        expect(bad.errors).to.match(/tty\/cols must be >= 1/);
      });

      it("should validate a background runCode with tty:true", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "python",
              code: "print('hi')",
              background: { name: "x", tty: true },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runCode with tty:false", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "python",
              code: "print('hi')",
              background: { name: "x", tty: false },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a background runCode with tty + waitUntil", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "python",
              code: "print('hi')",
              background: { name: "x", tty: true, waitUntil: { stdio: "/r/" } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject a background runCode with a non-boolean tty", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "python",
              code: "print('hi')",
              background: { name: "x", tty: "yes" },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should validate a closeSurface step (string name)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: "db" },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a closeSurface step (process object form)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: { process: "db" } },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a closeSurface step (array of surfaces)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: ["db", { process: "web" }] },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject an empty closeSurface array", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: [] },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an empty closeSurface object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: {} },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a closeSurface process object with an extra key", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: { process: "db", bogus: true } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a background that is not an object (e.g. true)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: { command: "my-server", background: true },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an unknown key inside background", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", bogus: true },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an unknown key inside waitUntil", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", waitUntil: { tcp: 5432 } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an empty waitUntil object (no conditions)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", waitUntil: {} },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an empty-string stdio condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", waitUntil: { stdio: "" } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject the old object-shaped port condition", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", waitUntil: { port: { port: 5432 } } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a background runShell without a name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { waitUntil: { delayMs: 1000 } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a background runCode without a name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runCode: {
              language: "bash",
              code: "sleep 100",
              background: { waitUntil: { delayMs: 1000 } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a waitUntil port that is out of range", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "srv", waitUntil: { port: 70000 } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a whitespace-only closeSurface name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: "   " },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a background process with a whitespace-only name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            runShell: {
              command: "my-server",
              background: { name: "   ", waitUntil: { delayMs: 1000 } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    describe("type to a process surface", function () {
      it("should validate surface as a string", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { type: { keys: ["2+2", "$ENTER$"], surface: "node" } },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate surface as a process object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: { keys: ["2+2", "$ENTER$"], surface: { process: "node" } },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate surface + waitUntil.stdio + timeout", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["2+2", "$ENTER$"],
              surface: "node",
              waitUntil: { stdio: "/4/" },
              timeout: 5000,
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate surface + waitUntil.delayMs", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["slow build"],
              surface: "node",
              waitUntil: { delayMs: 0 },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject an empty surface object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { type: { keys: ["x"], surface: {} } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should validate a browser surface object (Phase 3 branch)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { type: { keys: ["x"], surface: { browser: "chrome" } } },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject a process surface with an extra key", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: { keys: ["x"], surface: { process: "n", bogus: 1 } },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an empty waitUntil (minProperties)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: { keys: ["x"], surface: "node", waitUntil: {} },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a port probe in type waitUntil (service-only)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: "node",
              waitUntil: { port: { port: 3000 } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject waitUntil without a surface", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { type: { keys: ["x"], waitUntil: { stdio: "/4/" } } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a process surface combined with element targeting", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: { process: "node" },
              selector: "#q",
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    describe("multi-surface Phase 6: startSurface browser/process branches + parallel array", function () {
      it("should validate a minimal browser descriptor", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { startSurface: { browser: "chrome" } },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should validate a full browser descriptor (size, not window)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              browser: "firefox",
              name: "admin",
              headless: true,
              size: { width: 1366, height: 768 },
              viewport: { width: 1280, height: 720 },
              driverOptions: { "moz:firefoxOptions": {} },
            },
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject invalid browser descriptors", function () {
        for (const startSurface of [
          { browser: "opera" },
          { browser: "chrome", window: { width: 800, height: 600 } },
          { browser: "chrome", url: "https://example.com" },
          { browser: "chrome", waitUntil: { delayMs: 100 } },
          { browser: "chrome", timeout: 1000 },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { startSurface },
          });
          expect(
            result.valid,
            `expected invalid: ${JSON.stringify(startSurface)}`
          ).to.be.false;
        }
      });

      it("should validate a minimal process descriptor (name required)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { startSurface: { process: "node server.js", name: "api" } },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should validate a full process descriptor", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              process: "python",
              name: "repl",
              args: ["-q"],
              workingDirectory: "./sandbox",
              tty: true,
              waitUntil: {
                port: 8080,
                stdio: "/ready on \\d+/",
                httpGet: "http://localhost:8080/health",
                delayMs: 100,
              },
              timeout: 30000,
            },
          },
        });
        expect(result.valid, result.errors).to.be.true;
      });

      it("should reject invalid process descriptors", function () {
        for (const startSurface of [
          { process: "node server.js" },
          { process: "node", name: "api", waitUntil: {} },
          { process: "node", name: "api", env: { A: "b" } },
          { process: "  ", name: "api" },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { startSurface },
          });
          expect(
            result.valid,
            `expected invalid: ${JSON.stringify(startSurface)}`
          ).to.be.false;
        }
      });

      it("should validate parallel arrays: one element, mixed kinds, two devices", function () {
        for (const startSurface of [
          [{ browser: "chrome" }],
          [
            { browser: "chrome", name: "web" },
            { process: "node server.js", name: "api" },
            { app: "C:\\Windows\\System32\\notepad.exe" },
          ],
          [
            {
              app: "com.example.chat",
              name: "alice",
              device: { platform: "android", name: "Pixel_7" },
            },
            {
              app: "com.example.chat",
              name: "bob",
              device: { platform: "android", name: "Pixel_7_second" },
            },
          ],
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { startSurface },
          });
          expect(
            result.valid,
            `${JSON.stringify(startSurface)} -> ${result.errors}`
          ).to.be.true;
        }
      });

      it("should reject malformed arrays and kind-less descriptors", function () {
        for (const startSurface of [
          [],
          [{ name: "x" }],
          ["chrome"],
          { name: "x" },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { startSurface },
          });
          expect(
            result.valid,
            `expected invalid: ${JSON.stringify(startSurface)}`
          ).to.be.false;
        }
      });
    });

    describe("native app surfaces (phase A1): startSurface + app surface branch", function () {
      // --- startSurface: the app opener ---

      it("should validate a minimal startSurface (app path only)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { app: "C:\\Windows\\System32\\notepad.exe" },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a full desktop startSurface", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              app: "/Applications/Calculator.app",
              name: "calc",
              args: ["--reset"],
              env: { LOG_LEVEL: "debug" },
              driverOptions: { "appium:newCommandTimeout": 300 },
              waitUntil: { delayMs: 500, find: { elementText: "Ready" } },
              timeout: 30000,
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate the reserved mobile fields (install/activity/device object)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              app: "com.example.myapp",
              install: "./build/MyApp.apk",
              activity: ".MainActivity",
              device: {
                platform: "android",
                name: "Pixel_7",
                osVersion: "14",
                headless: true,
              },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a device string reference", function () {
        const byRef = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { app: "com.example.chat", device: "second-phone" },
          },
        });
        expect(byRef.valid).to.be.true;
      });

      // The unimplemented orientation, udid, and provider fields are gone (5.0).
      for (const [key, value] of [
        ["orientation", "landscape"],
        ["udid", "00008110-001234567890ABCD"],
        ["provider", { browserstack: { app: "bs://abc123" } }],
      ]) {
        it(`should reject the removed device field ${key}`, function () {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              startSurface: { app: "com.example.myapp", device: { platform: "ios", name: "iPhone 15", [key]: value } },
            },
          });
          expect(result.valid).to.be.false;
          expect(result.errors).to.include(`"additionalProperty":"${key}"`);
        });
      }

      it("should reject a startSurface without app", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { startSurface: { name: "calc" } },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject an empty app identifier", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { startSurface: { app: " " } },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a device without platform", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { app: "com.example.app", device: { name: "Pixel_7" } },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a desktop OS as a device platform", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              app: "com.example.app",
              device: { platform: "windows" },
            },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject unknown startSurface fields", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { app: "notepad.exe", automationName: "NovaWindows" },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a startSurface waitUntil.find with no finding fields", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: { app: "notepad.exe", waitUntil: { find: {} } },
          },
        });
        expect(result.valid).to.be.false;
      });

      // --- surface: the app reference branch ---

      it("should validate an app surface reference with window selectors", function () {
        for (const window of [undefined, "main", -1, { title: "/Find/" }]) {
          const surface =
            window === undefined ? { app: "notepad" } : { app: "notepad", window };
          const result = validate({
            schemaKey: "step_v3",
            object: { closeSurface: surface },
          });
          expect(result.valid, JSON.stringify(surface)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should reject a url criterion on an app window selector", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            closeSurface: { app: "notepad", window: { url: "/x/" } },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject a tab selector on an app surface (apps have windows, no tabs)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            closeSurface: { app: "notepad", tab: "cart" },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject crop on an app-surface screenshot at validation time", function () {
        const invalid = validate({
          schemaKey: "step_v3",
          object: {
            screenshot: {
              path: "app.png",
              surface: { app: "notepad" },
              crop: "Select",
            },
          },
        });
        expect(invalid.valid).to.be.false;

        // The same crop stays valid on a browser surface.
        const browserCrop = validate({
          schemaKey: "step_v3",
          object: {
            screenshot: {
              path: "page.png",
              surface: { browser: "chrome" },
              crop: "#header",
            },
          },
        });
        expect(browserCrop.valid).to.be.true;
        expect(browserCrop.errors).to.equal("");
      });

      // ADR 01221: `style` injects CSS into a web page, so app captures reject it;
      // `stable` only compares PNGs, so they keep it.
      it("should reject style on an app-surface screenshot and allow stable", function () {
        const styled = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "app.png", surface: { app: "notepad" }, style: "a { color: red; }" } },
        });
        expect(styled.valid).to.be.false;

        // ADR 01224: a whole page is a browser document.
        const fullPage = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "app.png", surface: { app: "notepad" }, fullPage: true } },
        });
        expect(fullPage.valid).to.be.false;

        const animations = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "app.png", surface: { app: "notepad" }, animations: "disabled" } },
        });
        expect(animations.valid).to.be.false;

        const stable = validate({
          schemaKey: "step_v3",
          object: { screenshot: { path: "app.png", surface: { app: "notepad" }, stable: true } },
        });
        expect(stable.valid, JSON.stringify(stable.errors)).to.be.true;
      });

      it("should validate app surfaces on find/click/screenshot", function () {
        const steps = [
          { find: { elementText: "Text Editor", surface: { app: "notepad" } } },
          { click: { elementText: "Save", surface: { app: "notepad", window: -1 } } },
          { screenshot: { path: "app.png", surface: { app: "notepad" } } },
        ];
        for (const step of steps) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, JSON.stringify(step)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate type to an app surface with app readiness", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["hello"],
              surface: { app: "notepad" },
              waitUntil: { delayMs: 250 },
              timeout: 5000,
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject process readiness (stdio) on an app surface", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["hello"],
              surface: { app: "notepad" },
              waitUntil: { stdio: "/ready/" },
            },
          },
        });
        expect(result.valid).to.be.false;
      });
    });

    describe("native app surfaces (phase A3a): mobile contexts + revised device descriptor", function () {
      // --- context_v3: android/ios target platforms ---

      it("should validate an android target platform in a context", function () {
        for (const platforms of ["android", "ios", ["android", "ios"]]) {
          const result = validate({
            schemaKey: "context_v3",
            object: { platforms },
          });
          expect(result.valid, JSON.stringify(platforms)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate a context device (reference form, platform implied)", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: "android", device: { name: "pixel7" } },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a context device (provisioning form)", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: {
            platforms: "android",
            device: {
              name: "phone",
              deviceType: "phone",
              osVersion: "14",
              headless: true,
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a context device string reference", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: "android", device: "pixel7" },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject an unknown context device field", function () {
        const result = validate({
          schemaKey: "context_v3",
          object: { platforms: "android", device: { name: "p", foo: 1 } },
        });
        expect(result.valid).to.be.false;
      });

      // --- deviceDescriptor: deviceType replaces the old reserved `type` ---

      it("should validate deviceType phone and tablet on a startSurface device", function () {
        for (const deviceType of ["phone", "tablet"]) {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              startSurface: {
                app: "com.example.app",
                device: { platform: "android", name: "d", deviceType },
              },
            },
          });
          expect(result.valid, deviceType).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should reject the retired reserved `type` device field", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              app: "com.example.app",
              device: { platform: "android", name: "d", type: "emulator" },
            },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should reject an unknown deviceType value", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              app: "com.example.app",
              device: { platform: "android", name: "d", deviceType: "tv" },
            },
          },
        });
        expect(result.valid).to.be.false;
      });

      it("should still require platform on a startSurface device object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            startSurface: {
              app: "com.example.app",
              device: { name: "pixel7", deviceType: "phone" },
            },
          },
        });
        expect(result.valid).to.be.false;
      });
    });

    describe("browser surfaces (Phase 3): window/tab targeting", function () {
      // --- surface browser branch shapes ---

      it("should validate a full browser surface (engine + window + tab)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: {
              selector: "#checkout",
              surface: { browser: "chrome", window: "main", tab: "cart" },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate tab selection by index and negative index", function () {
        for (const tab of [0, 2, -1, -2]) {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              find: { elementText: "Order", surface: { browser: "firefox", tab } },
            },
          });
          expect(result.valid, `tab: ${tab}`).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate tab/window selection by criteria object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            find: {
              elementText: "Order #",
              surface: {
                browser: "chrome",
                window: { name: "admin" },
                tab: { title: "/Cart/", url: "/checkout/", index: 1 },
              },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a browser surface with a name (multi-browser targeting)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: { selector: "#a", surface: { browser: "chrome", name: "secondary" } },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject an unknown browser engine", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { click: { selector: "#a", surface: { browser: "opera" } } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a browser surface with an extra key", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: { selector: "#a", surface: { browser: "chrome", bogus: 1 } },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject an empty tab selector object", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: { selector: "#a", surface: { browser: "chrome", tab: {} } },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject a tab selector object with unknown keys", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: { selector: "#a", surface: { browser: "chrome", tab: { handle: "x" } } },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("coerces a non-integer tab index to a name string (coerceTypes)", function () {
        // Ajv runs with coerceTypes: true, so 1.5 can't be rejected while the
        // by-name string branch exists — it coerces to the name "1.5", which
        // resolves (and cleanly no-matches) at runtime like any other name.
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: { selector: "#a", surface: { browser: "chrome", tab: 1.5 } },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.object.click.surface.tab).to.equal("1.5");
      });

      // --- per-step wiring (allowed kinds only) ---

      it("should validate surface (string form) on every browser-targeting step", function () {
        const steps = [
          { click: { selector: "#a", surface: "chrome" } },
          { find: { elementText: "Cart", surface: "chrome" } },
          {
            dragAndDrop: { source: "#a", target: "#b", surface: "chrome" },
          },
          { runBrowserScript: { script: "return 1;", surface: "chrome" } },
          { screenshot: { path: "shot.png", surface: "chrome" } },
          { record: { path: "rec.mp4", surface: "chrome" } },
          { goTo: { url: "https://example.com", surface: "chrome" } },
        ];
        for (const step of steps) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, JSON.stringify(step)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate surface (browser object form) on every browser-targeting step", function () {
        const surface = { browser: "chrome", tab: "cart" };
        const steps = [
          { click: { selector: "#a", surface } },
          { find: { elementText: "Cart", surface } },
          { dragAndDrop: { source: "#a", target: "#b", surface } },
          { runBrowserScript: { script: "return 1;", surface } },
          { screenshot: { path: "shot.png", surface } },
          { record: { path: "rec.mp4", surface } },
          { goTo: { url: "https://example.com", surface } },
          { type: { keys: ["hi"], selector: "#q", surface } },
        ];
        for (const step of steps) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, JSON.stringify(step)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should reject a process surface on browser-only steps", function () {
        const surface = { process: "web" };
        const steps = [
          { click: { selector: "#a", surface } },
          { find: { elementText: "Cart", surface } },
          { dragAndDrop: { source: "#a", target: "#b", surface } },
          { runBrowserScript: { script: "return 1;", surface } },
          { screenshot: { path: "shot.png", surface } },
          { record: { path: "rec.mp4", surface } },
          { goTo: { url: "https://example.com", surface } },
        ];
        for (const step of steps) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, JSON.stringify(step)).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should reject a process-NAME string surface on browser-only steps", function () {
        // Browser-only steps can never target a process, so the bare-string
        // form is restricted to the engine enum — a process name like "web"
        // must be rejected at validation time, not left to fail at runtime.
        const surface = "web";
        const steps = [
          { click: { selector: "#a", surface } },
          { find: { elementText: "Cart", surface } },
          { dragAndDrop: { source: "#a", target: "#b", surface } },
          { runBrowserScript: { script: "return 1;", surface } },
          { screenshot: { path: "shot.png", surface } },
          { record: { path: "rec.mp4", surface } },
          { goTo: { url: "https://example.com", surface } },
        ];
        for (const step of steps) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, JSON.stringify(step)).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should still validate a process-NAME string surface on type/closeSurface (all kinds allowed)", function () {
        const result1 = validate({
          schemaKey: "step_v3",
          object: { type: { keys: ["x"], surface: "web" } },
        });
        expect(result1.valid).to.be.true;
        expect(result1.errors).to.equal("");
        const result2 = validate({
          schemaKey: "step_v3",
          object: { closeSurface: "web" },
        });
        expect(result2.valid).to.be.true;
        expect(result2.errors).to.equal("");
      });

      it("should reject an unknown engine keyword as a bare-string surface on browser-only steps", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { click: { selector: "#a", surface: "opera" } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      // --- goTo newTab / newWindow ---

      it("should validate every newTab shape", function () {
        for (const newTab of [true, false, "cart", { name: "cart" }]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { goTo: { url: "https://example.com", newTab } },
          });
          expect(result.valid, JSON.stringify(newTab)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate every newWindow shape", function () {
        for (const newWindow of [
          true,
          false,
          "admin",
          { name: "admin" },
          { name: "admin", tab: "overview" },
          { tab: "overview" },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { goTo: { url: "https://example.com", newWindow } },
          });
          expect(result.valid, JSON.stringify(newWindow)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate newTab combined with a surface window selector", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: {
              url: "/checkout",
              surface: { browser: "chrome", window: "main" },
              newTab: "cart",
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject newTab and newWindow together", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com", newTab: "a", newWindow: "b" },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject newTab combined with a surface tab selector", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: {
              url: "/checkout",
              surface: { browser: "chrome", tab: "cart" },
              newTab: true,
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject newWindow combined with a surface window or tab selector", function () {
        for (const surface of [
          { browser: "chrome", window: "main" },
          { browser: "chrome", tab: "cart" },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: {
              goTo: { url: "/admin", surface, newWindow: true },
            },
          });
          expect(result.valid, JSON.stringify(surface)).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      it("should reject a whitespace-only newTab name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { goTo: { url: "https://example.com", newTab: "   " } },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject unknown keys inside newTab/newWindow objects", function () {
        for (const goTo of [
          { url: "https://example.com", newTab: { name: "a", bogus: 1 } },
          { url: "https://example.com", newWindow: { name: "a", bogus: 1 } },
        ]) {
          const result = validate({ schemaKey: "step_v3", object: { goTo } });
          expect(result.valid, JSON.stringify(goTo)).to.be.false;
          expect(result.errors).to.be.a("string");
        }
      });

      // --- type readiness with a browser surface ---

      it("should validate type + browser surface + browser waitUntil", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["hello", "$ENTER$"],
              selector: "#q",
              surface: { browser: "chrome", tab: "cart" },
              waitUntil: {
                networkIdleTime: 500,
                domIdleTime: 1000,
                find: { selector: ".result" },
              },
              timeout: 10000,
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject type + browser surface + process waitUntil (stdio)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: { browser: "chrome" },
              waitUntil: { stdio: "/4/" },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should reject type + process surface + browser waitUntil (find)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: { process: "node" },
              waitUntil: { find: { selector: ".ready" } },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should validate type + browser-engine STRING surface + browser waitUntil", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: "chrome",
              waitUntil: { find: { selector: ".ready" } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject type + browser-engine STRING surface + process waitUntil (stdio)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: "chrome",
              waitUntil: { stdio: "/ready/" },
            },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });

      it("should still validate a process (non-engine) STRING surface with stdio waitUntil", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["x"],
              surface: "node",
              waitUntil: { stdio: "/ready/" },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should trim a criteria-object name selector the same as the by-name form", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: {
              selector: "#a",
              surface: { browser: "chrome", tab: { name: " cart " } },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.object.click.surface.tab.name).to.equal("cart");
      });

      // --- closeSurface browser forms ---

      it("should validate closeSurface with a browser tab reference", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: { browser: "chrome", tab: "cart" } },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate closeSurface with a browser window reference", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: { closeSurface: { browser: "chrome", window: "admin" } },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a mixed closeSurface array (process + browser tab)", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            closeSurface: [
              "web",
              { process: "api" },
              { browser: "chrome", tab: -1 },
            ],
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject a closeSurface browser object with an extra key", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            closeSurface: { browser: "chrome", tab: "cart", bogus: true },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    describe("browser surfaces (Phase 4): multiple browsers", function () {
      // Phase 4 activates shapes Phase 3 shipped schema-side but gated at
      // runtime (ADR 01019). These pins keep the multi-browser forms valid.

      it("should validate goTo opening a second engine by bare keyword", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: { url: "https://example.com/admin", surface: "firefox" },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate goTo opening a named browser surface", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            goTo: {
              url: "https://example.com",
              surface: { browser: "chrome", name: "shopper" },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate a named browser surface with window/tab selectors", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            type: {
              keys: ["hi"],
              selector: "#q",
              surface: { browser: "chrome", name: "shopper", window: "main", tab: -1 },
            },
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should validate whole-browser closeSurface forms", function () {
        for (const closeSurface of [
          "chrome",
          { browser: "firefox" },
          { browser: "chrome", name: "shopper" },
        ]) {
          const result = validate({
            schemaKey: "step_v3",
            object: { closeSurface },
          });
          expect(result.valid, JSON.stringify(closeSurface)).to.be.true;
          expect(result.errors).to.equal("");
        }
      });

      it("should validate a closeSurface array mixing whole browsers and a process", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            closeSurface: ["chrome", { browser: "firefox", name: "admin" }, { process: "api" }],
          },
        });
        expect(result.valid).to.be.true;
        expect(result.errors).to.equal("");
      });

      it("should reject a named browser surface with an empty name", function () {
        const result = validate({
          schemaKey: "step_v3",
          object: {
            click: { selector: "#a", surface: { browser: "chrome", name: "  " } },
          },
        });
        expect(result.valid).to.be.false;
        expect(result.errors).to.be.a("string");
      });
    });

    // ADR 01171: durations can't be negative. ADR 01172: no browser aliases.
    describe("process and surface tightening (5.0)", function () {
      const step = (object) => validate({ schemaKey: "step_v3", object });

      // Durations and delays start at 0, which means "don't wait".
      for (const [name, object] of [
        ["a negative wait", { wait: -5 }],
        ["a negative waitUntil.delayMs", { runShell: { command: "x", background: { name: "a", waitUntil: { delayMs: -1 } } } }],
      ]) {
        it(`rejects ${name}`, function () {
          const result = step(object);
          expect(result.valid).to.be.false;
          expect(result.errors).to.include("must be >= 0");
        });
      }

      it("accepts a wait and a delayMs of 0", function () {
        expect(step({ wait: 0 }).valid).to.be.true;
        expect(step({ runShell: { command: "x", background: { name: "a", waitUntil: { delayMs: 0 } } } }).valid).to.be.true;
      });

      // Timeouts start at 1: 0 meant "at once" in some actions and "no limit" in others.
      for (const timeout of [0, -1]) {
        for (const [name, object] of [
          ["runShell", { runShell: { command: "echo", timeout } }],
          ["runCode", { runCode: { language: "js", code: "1", timeout } }],
          ["a startSurface process", { startSurface: { process: "x", name: "p", timeout } }],
          ["a startSurface app", { startSurface: { app: "notepad", timeout } }],
        ]) {
          it(`rejects a ${name} timeout of ${timeout}`, function () {
            const result = step(object);
            expect(result.valid).to.be.false;
            expect(result.errors).to.include("must be >= 1");
          });
        }
      }

      for (const [name, object] of [
        ["runShell", { runShell: { command: "echo", timeout: 1 } }],
        ["runCode", { runCode: { language: "js", code: "1", timeout: 1 } }],
        ["a startSurface process", { startSurface: { process: "x", name: "p", timeout: 1 } }],
        ["a startSurface app", { startSurface: { app: "notepad", timeout: 1 } }],
      ]) {
        it(`accepts a ${name} timeout of 1`, function () {
          expect(step(object).valid).to.be.true;
        });
      }

      it("keeps wait: true and wait: 1 as authored when not normalizing", function () {
        expect(validate({ schemaKey: "step_v3", object: { wait: true }, addDefaults: false }).object.wait).to.equal(true);
        expect(validate({ schemaKey: "step_v3", object: { wait: 1 }, addDefaults: false }).object.wait).to.equal(1);
      });

      for (const [name, object] of [
        ["a startSurface browser", { startSurface: { browser: "edge" } }],
        ["a startSurface browser in an array", { startSurface: [{ browser: "edge", name: "corp" }] }],
        ["a browser surface object", { click: { selector: "#a", surface: { browser: "edge" } } }],
        ["a browser-only surface keyword", { runBrowserScript: { script: "1", surface: "edge" } }],
      ]) {
        it(`rejects edge as ${name}`, function () {
          const result = step(object);
          expect(result.valid).to.be.false;
          expect(result.errors).to.include('"allowedValues":["chrome","firefox","safari","webkit"]');
        });
      }

      it("treats a bare 'edge' surface as a process name", function () {
        expect(step({ closeSurface: "edge" }).valid).to.be.true;
      });
    });
  });

  describe("httpRequest statusCodes shapes", function () {
    it("accepts a single integer", function () {
      const result = validate({
        schemaKey: "step_v3",
        object: { httpRequest: { url: "https://example.com", statusCodes: 404 } },
      });
      expect(result.valid, result.errors).to.be.true;
    });

    it("still accepts an array of integers", function () {
      const result = validate({
        schemaKey: "step_v3",
        object: { httpRequest: { url: "https://example.com", statusCodes: [200, 404] } },
      });
      expect(result.valid, result.errors).to.be.true;
    });

    it("rejects a non-numeric string", function () {
      const result = validate({
        schemaKey: "step_v3",
        object: { httpRequest: { url: "https://example.com", statusCodes: "ok" } },
      });
      expect(result.valid).to.be.false;
    });
  });

  describe("config environment arch", function () {
    for (const arch of [
      "arm",
      "arm64",
      "ia32",
      "loong64",
      "mips",
      "mipsel",
      "ppc",
      "ppc64",
      "riscv64",
      "s390",
      "s390x",
      "x64",
    ]) {
      it(`accepts Node's os.arch() value ${arch}`, function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { environment: { platform: "linux", arch } },
        });
        expect(result.valid, result.errors).to.be.true;
      });
    }

    for (const arch of ["arm32", "x32"]) {
      it(`rejects the non-Node value ${arch}`, function () {
        const result = validate({
          schemaKey: "config_v3",
          object: { environment: { platform: "linux", arch } },
        });
        expect(result.valid).to.be.false;
      });
    }
  });

  describe("$schema is a free-form string", function () {
    const legacy = (name) =>
      `https://raw.githubusercontent.com/doc-detective/common/refs/heads/main/dist/schemas/${name}_v3.schema.json`;
    const versioned = (name) =>
      `https://unpkg.com/doc-detective-common@5/dist/schemas/${name}_v3.schema.json`;
    const cases = {
      spec_v3: { name: "spec", object: { tests: [{ steps: [{ wait: 1 }] }] } },
      config_v3: { name: "config", object: {} },
      context_v3: { name: "context", object: { platforms: "linux" } },
      step_v3: { name: "step", object: { wait: 1 } },
      test_v3: { name: "test", object: { steps: [{ wait: 1 }] } },
    };

    for (const [schemaKey, { name, object }] of Object.entries(cases)) {
      for (const [label, $schema] of [
        ["the versioned unpkg URL", versioned(name)],
        ["the legacy URL", legacy(name)],
        ["a local path", `./schemas/${name}_v3.schema.json`],
      ]) {
        it(`${schemaKey} accepts ${label}`, function () {
          const result = validate({ schemaKey, object: { ...object, $schema } });
          expect(result.valid, result.errors).to.be.true;
        });
      }

      it(`${schemaKey} rejects an empty $schema`, function () {
        const result = validate({ schemaKey, object: { ...object, $schema: "" } });
        expect(result.valid).to.be.false;
      });

      it(`${schemaKey} rejects a non-string $schema`, function () {
        const result = validate({ schemaKey, object: { ...object, $schema: {} } });
        expect(result.valid).to.be.false;
      });
    }
  });

  // ADR 01178: environment variables whose values output shows, on the config,
  // a spec, or a test. A string[] of names, `*` as a wildcard.
  describe("publicVariables", function () {
    const shapes = {
      config_v3: (publicVariables) => ({ publicVariables }),
      spec_v3: (publicVariables) => ({ publicVariables, tests: [{ steps: [{ runShell: "echo hi" }] }] }),
      test_v3: (publicVariables) => ({ publicVariables, steps: [{ runShell: "echo hi" }] }),
    };
    for (const [schemaKey, wrap] of Object.entries(shapes)) {
      it(`${schemaKey} accepts a list of names and patterns`, function () {
        const result = validate({ schemaKey, object: wrap(["BASE_URL", "DOCS_*", "*"]) });
        expect(result.valid, result.errors).to.be.true;
        expect(result.object.publicVariables).to.deep.equal(["BASE_URL", "DOCS_*", "*"]);
      });

      it(`${schemaKey} rejects a bare string`, function () {
        const result = validate({ schemaKey, object: wrap("BASE_URL") });
        expect(result.valid).to.be.false;
        expect(result.errors).to.include("publicVariables");
      });

      it(`${schemaKey} rejects an empty or whitespace-only name`, function () {
        expect(validate({ schemaKey, object: wrap([""]) }).valid).to.be.false;
        expect(validate({ schemaKey, object: wrap([" \t"]) }).valid).to.be.false;
      });
    }
  });

  // ADR 01255.
  describe("frame", function () {
    const steps = (frame) => [
      { find: { elementText: "Pay", frame } },
      { click: { selector: "#pay", frame } },
      { type: { keys: "4242", selector: "#card", frame } },
      { upload: { selector: "#receipt", path: "a.pdf", frame } },
    ];

    it("accepts one selector or a list, and keeps it as authored", function () {
      for (const frame of ["#checkout", ["#outer", "iframe[name=inner]"]]) {
        for (const step of steps(frame)) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, `expected valid: ${JSON.stringify(step)}: ${result.errors}`).to.be.true;
          expect(Object.values(result.object)[0].frame).to.deep.equal(frame);
        }
      }
    });

    it("rejects an object, empty selectors, and an empty list", function () {
      for (const frame of [{}, "", " ", [], [""], ["#outer", {}]]) {
        for (const step of steps(frame)) {
          const result = validate({ schemaKey: "step_v3", object: step });
          expect(result.valid, `expected invalid: ${JSON.stringify(step)}`).to.be.false;
        }
      }
    });

    it("needs a finding field in find and click, and stays out of other element targets", function () {
      for (const step of [
        { find: { frame: "#checkout" } },
        { click: { frame: "#checkout" } },
        { dragAndDrop: { source: { selector: "#a", frame: "#checkout" }, target: "#b" } },
        { goTo: { url: "https://example.com", waitUntil: { find: { selector: "#a", frame: "#checkout" } } } },
        { screenshot: { path: "a.png", crop: { selector: "#a", frame: "#checkout" } } },
      ]) {
        const result = validate({ schemaKey: "step_v3", object: step });
        expect(result.valid, `expected invalid: ${JSON.stringify(step)}`).to.be.false;
      }
    });
  });

  describe("elementImage", function () {
    const forms = {
      "a path": "icons/save.svg",
      "an object with a path": { path: "icons/save.svg" },
      "an object with base64": { base64: "iVBORw0KGgo=" },
      "a threshold": { path: "icons/save.svg", threshold: 0.95 },
      "the highest threshold": { path: "icons/save.svg", threshold: 1 },
      "a color": { path: "icons/save.svg", color: "#1a5fb4" },
      "every field": { base64: "iVBORw0KGgo=", threshold: 0.8, color: "#1A5FB4" },
    };
    const invalid = {
      "an empty string": "",
      "neither path nor base64": { threshold: 0.9 },
      "both path and base64": { path: "a.png", base64: "iVBORw0KGgo=" },
      "an empty path": { path: "" },
      "an empty base64": { base64: "" },
      "a threshold of 0": { path: "a.png", threshold: 0 },
      "a threshold above 1": { path: "a.png", threshold: 1.5 },
      "a color name": { path: "a.png", color: "red" },
      "a three-digit color": { path: "a.png", color: "#123" },
      "an unknown field": { path: "a.png", scale: 2 },
    };
    const steps = {
      find: (image) => ({ find: { elementImage: image } }),
      click: (image) => ({ click: { elementImage: image, button: "right" } }),
      "dragAndDrop source": (image) => ({ dragAndDrop: { source: { elementImage: image }, target: "#drop" } }),
      "dragAndDrop target": (image) => ({ dragAndDrop: { source: "#drag", target: { elementImage: image } } }),
      type: (image) => ({ type: { keys: "text", elementImage: image } }),
      "goTo.waitUntil.find": (image) => ({ goTo: { url: "https://example.com", waitUntil: { find: { elementImage: image } } } }),
      "screenshot.crop": (image) => ({ screenshot: { path: "a.png", crop: { elementImage: image } } }),
      "screenshot annotation": (image) => ({ screenshot: { path: "a.png", annotations: [{ outline: { elementImage: image } }] } }),
      annotate: (image) => ({ annotate: { add: [{ outline: { elementImage: image } }] } }),
    };

    for (const [name, build] of Object.entries(steps)) {
      describe(name, function () {
        for (const [label, image] of Object.entries(forms)) {
          it(`accepts ${label}`, function () {
            const result = validate({ schemaKey: "step_v3", object: build(image) });
            expect(result.valid, result.errors).to.be.true;
          });
        }
        for (const [label, image] of Object.entries(invalid)) {
          it(`rejects ${label}`, function () {
            expect(validate({ schemaKey: "step_v3", object: build(image) }).valid).to.be.false;
          });
        }
      });
    }

    it("is accepted by waitUntil_v3", function () {
      const result = validate({ schemaKey: "waitUntil_v3", object: { find: { elementImage: "a.png" } } });
      expect(result.valid, result.errors).to.be.true;
    });

    it("works alongside other criteria", function () {
      const result = validate({ schemaKey: "step_v3", object: { find: { selector: "#toolbar", elementImage: "a.png" } } });
      expect(result.valid, result.errors).to.be.true;
    });

    it("doesn't inject a default threshold, since the runtime owns it", function () {
      const result = validate({ schemaKey: "step_v3", object: { find: { elementImage: { path: "a.png" } } } });
      expect(result.object.find.elementImage).to.deep.equal({ path: "a.png" });
    });
  });

// ADR 01261: a test's `before` and `after` take a path or inline steps.
describe("test_v3 inline before and after steps", function () {
  const steps = [{ runShell: "echo hi" }];
  for (const field of ["before", "after"]) {
    it(`accepts ${field} as a path`, function () {
      const result = validate({ schemaKey: "test_v3", object: { steps, [field]: "cleanup.json" } });
      expect(result.valid, result.errors).to.equal(true);
      expect(result.object[field]).to.equal("cleanup.json");
    });
    it(`accepts ${field} as an array of steps`, function () {
      const result = validate({ schemaKey: "test_v3", object: { steps, [field]: [{ runShell: "echo bye" }] } });
      expect(result.valid, result.errors).to.equal(true);
      expect(result.object[field]).to.deep.equal([{ runShell: "echo bye" }]);
    });
    it(`rejects ${field} as an empty array`, function () {
      const result = validate({ schemaKey: "test_v3", object: { steps, [field]: [] } });
      expect(result.valid).to.equal(false);
    });
    it(`rejects ${field} with an item that isn't an object (step validity is checked once merged)`, function () {
      const result = validate({ schemaKey: "test_v3", object: { steps, [field]: ["echo bye"] } });
      expect(result.valid).to.equal(false);
    });
  }
});

// ADR 01311: captions and voiceover on `record`, `caption` on steps, `voiceover` in config.
describe("record captions and voiceover", function () {
  const step = (record) => validate({ schemaKey: "step_v3", object: { record } });

  it("accepts captions as true, and as each object form", function () {
    for (const captions of [true, false, { format: "vtt" }, { format: "srt", embed: false, burn: true }, {}]) {
      const r = step({ path: "out.mp4", captions });
      expect(r.valid, `${JSON.stringify(captions)} -> ${r.errors}`).to.equal(true);
    }
  });

  it("rejects an unknown caption format or field", function () {
    for (const captions of [{ format: "ass" }, { embed: "yes" }, { color: "red" }, "vtt"]) {
      expect(step({ path: "out.mp4", captions }).valid, JSON.stringify(captions)).to.equal(false);
    }
  });

  it("accepts voiceover as true, false, and an object", function () {
    for (const voiceover of [
      true,
      false,
      {},
      "heart",
      "michael",
      { voice: "michael", speed: 1.2, quality: "int8" },
      { pronunciations: "pronunciations.json" },
      { pronunciations: { kubectl: "cube control", SQL: { say: "sequel" }, Grafana: { phonemes: "ɡɹəfˈɑnə" } } },
    ]) {
      const r = step({ path: "out.mp4", voiceover });
      expect(r.valid, `${JSON.stringify(voiceover)} -> ${r.errors}`).to.equal(true);
    }
  });

  it("rejects a malformed voiceover", function () {
    for (const voiceover of [
      "af_heart",
      "george",
      "",
      { voice: "af_heart" },
      { voice: "bella" },
      { name: "michael" },
      { speed: 0 },
      { speed: 3 },
      { quality: "high" },
      { pronunciations: "" },
      { pronunciations: { "": "x" } },
      { pronunciations: { k: "" } },
      { pronunciations: { k: { say: "a", phonemes: "b" } } },
      { pronunciations: { k: {} } },
      { engine: "pocket" },
    ]) {
      expect(step({ path: "out.mp4", voiceover }).valid, JSON.stringify(voiceover)).to.equal(false);
    }
  });

  it("accepts a caption string on any step, and rejects an empty one", function () {
    for (const object of [{ click: "Save", caption: "Save your work." }, { record: true, caption: "Here we go." }]) {
      const r = validate({ schemaKey: "step_v3", object });
      expect(r.valid, r.errors).to.equal(true);
    }
    expect(validate({ schemaKey: "step_v3", object: { click: "Save", caption: "" } }).valid).to.equal(false);
    // A number isn't rejected: AJV coerces it to a string, as for every string field (ADR 01161).
    expect(validate({ schemaKey: "step_v3", object: { click: "Save", caption: " " } }).valid).to.equal(false);
  });

  it("accepts a top-level voiceover default in config", function () {
    for (const voiceover of ["michael", { voice: "heart" }, { pronunciations: ".doc-detective/pronunciations.json" }]) {
      const r = validate({ schemaKey: "config_v3", object: { voiceover } });
      expect(r.valid, r.errors).to.equal(true);
    }
    expect(validate({ schemaKey: "config_v3", object: { voiceover: { speed: "fast" } } }).valid).to.equal(false);
  });
});
