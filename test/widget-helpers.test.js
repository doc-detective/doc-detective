import assert from "node:assert/strict";
import { collectVariables, isSecretName, maskReport, maskSecrets, neededVariables, noteSecrets, operationMethod, toCurl, writeSteps } from "../dist/widget/helpers.js";

describe("widget helpers", function () {
  describe("collectVariables", function () {
    it("lists each $VAR in the spec's string values once, in order", function () {
      const spec = {
        tests: [
          {
            steps: [
              { httpRequest: { url: "$BASE_URL/users/$USER_ID", request: { headers: { Authorization: "Bearer $API_KEY" } } } },
              { checkLink: "$BASE_URL/health" },
            ],
          },
        ],
      };
      assert.deepEqual(collectVariables(spec), ["BASE_URL", "USER_ID", "API_KEY"]);
    });

    it("includes names a spec- or test-level `if` reads, before the steps' names", function () {
      const spec = {
        if: "$REGION == eu",
        tests: [{ if: "$PLAN == pro", steps: [{ httpRequest: "$BASE/a" }] }],
      };
      assert.deepEqual(collectVariables(spec), ["REGION", "PLAN", "BASE"]);
    });

    it("leaves out names set by an earlier step's variables, and $$ meta-values", function () {
      const spec = {
        tests: [
          { steps: [{ httpRequest: "$BASE/a", variables: { ID: "$$response.body.id" } }] },
          { steps: [{ httpRequest: "$BASE/a/$ID" }] },
        ],
      };
      assert.deepEqual(collectVariables(spec), ["BASE"]);
    });

    it("keeps a name used before the step that sets it", function () {
      const spec = { tests: [{ steps: [{ httpRequest: "$X" }, { wait: 1, variables: { X: "1" } }] }] };
      assert.deepEqual(collectVariables(spec), ["X"]);
    });

    it("keeps a name whose only setter is behind a test or step `if`", function () {
      const spec = {
        tests: [
          { if: "$GATE == on", steps: [{ wait: 1, variables: { TOKEN: "x" } }] },
          { steps: [{ wait: 1, if: "$$steps.a.outputs.x == 1", variables: { OTHER: "y" } }, { httpRequest: "$BASE/$TOKEN/$OTHER" }] },
        ],
      };
      assert.deepEqual(collectVariables(spec), ["GATE", "BASE", "TOKEN", "OTHER"]);
    });

    it("keeps a name whose setter a `goToStep` can jump over, and not one it can't", function () {
      const steps = (onPass) => [
        { wait: 1, onPass },
        { wait: 1, variables: { ID: "x" } },
        { stepId: "use", httpRequest: "http://x/$ID" },
      ];
      assert.deepEqual(collectVariables({ tests: [{ steps: steps([{ goToStep: "use" }]) }] }), ["ID"]);
      assert.deepEqual(collectVariables({ tests: [{ steps: steps([{ retry: { limit: 1 } }]) }] }), []);
      // A jump back runs the setter again, and a jump to the setter runs it.
      const poll = [{ stepId: "a", wait: 1, variables: { ID: "x" } }, { httpRequest: "http://x/$ID", onFail: [{ goToStep: "a" }] }];
      assert.deepEqual(collectVariables({ tests: [{ steps: poll }] }), []);
      const onto = [{ wait: 1, onPass: [{ goToStep: "set" }] }, { wait: 1 }, { stepId: "set", wait: 1, variables: { ID: "x" } }, { httpRequest: "http://x/$ID" }];
      assert.deepEqual(collectVariables({ tests: [{ steps: onto }] }), []);
    });

    it("keeps a name whose setter is sure to be skipped on a page", function () {
      const set = (more, test = {}) => ({ tests: [{ steps: [{ wait: 1, variables: { ID: "x" }, ...more }], ...test }, { steps: [{ httpRequest: "http://x/$ID" }] }] });
      assert.deepEqual(collectVariables(set({})), []);
      assert.deepEqual(collectVariables(set({ unsafe: true })), ["ID"]);
      assert.deepEqual(collectVariables(set({ wait: undefined, runShell: "x" })), ["ID"]);
      assert.deepEqual(collectVariables(set({}, { runOn: [{ platforms: ["mac"] }] })), ["ID"]);
      assert.deepEqual(collectVariables(set({}, { runOn: [{}] })), []);
    });

    it("includes names in the `openApi` entries a step uses", function () {
      const openApi = [
        { name: "a", descriptionPath: "$UNUSED/a.json", server: "https://$API_HOST", headers: { Authorization: "$API_KEY" } },
        { name: "b", descriptionPath: "b.json", server: "https://$OTHER" },
      ];
      const spec = (op, test = {}) => ({ openApi, tests: [{ steps: [{ httpRequest: { openApi: op } }], ...test }] });
      assert.deepEqual(collectVariables(spec({ name: "a", operationId: "x" })), ["API_HOST", "API_KEY"]);
      assert.deepEqual(collectVariables(spec({ operationId: "x" })), ["API_HOST", "API_KEY", "OTHER"]);
      assert.deepEqual(collectVariables(spec({ name: "a", operationId: "x" }, { openApi: [{ name: "a", server: "$MINE" }] })), ["MINE"]);
      assert.deepEqual(collectVariables({ openApi, tests: [{ steps: [{ httpRequest: "http://x" }] }] }), []);
    });

    it("returns nothing for a spec without tests", function () {
      assert.deepEqual(collectVariables({}), []);
    });
  });

  it("treats key, token, secret, password and auth names as secrets", function () {
    for (const name of ["API_KEY", "token", "CLIENT_SECRET", "Password", "AUTH_HEADER"]) assert.ok(isSecretName(name), name);
    for (const name of ["BASE_URL", "USER_ID"]) assert.ok(!isSecretName(name), name);
  });

  it("matches secret words whole, across case and separator styles", function () {
    for (const name of ["API_KEY", "apiKey", "accessToken", "AUTH_HEADER", "Authorization", "clientSecret", "db_password", "APIKEY", "apitoken", "x-api-key", "BEARER", "PRIVATEKEY", "accesskey", "AWS_SECRETKEY"]) {
      assert.ok(isSecretName(name), name);
    }
    for (const name of ["monkey", "keynote", "authority", "tokenize", "ORDER_ID", "BASE_URL", "author", "passenger"]) {
      assert.ok(!isSecretName(name), name);
    }
  });

  it("masks secret values anywhere in a value, without changing the original", function () {
    const value = { headers: { Authorization: "Bearer s3cr3t" }, list: ["s3cr3t", 1], keep: "public" };
    assert.deepEqual(maskSecrets(value, [["TOKEN", "s3cr3t"], ["EMPTY", ""]]), { headers: { Authorization: "Bearer ••••••" }, list: ["••••••", 1], keep: "public" });
    assert.equal(value.headers.Authorization, "Bearer s3cr3t");
  });

  it("masks the longest overlapping secret first, leaving no fragment", function () {
    assert.equal(maskSecrets("passw0rd and pass", [["A_KEY", "pass"], ["B_KEY", "passw0rd"]]), "•••••• and ••••••");
  });

  it("masks a number whose digits hold a secret, in masking and in curl", function () {
    assert.deepEqual(maskSecrets({ token: 12345, other: 7 }, [["TOKEN", "12345"]]), { token: "••••••", other: 7 });
    const curl = toCurl({ url: "http://x/", method: "post", request: { body: { token: 12345 } } }, [["API_TOKEN", "12345"]]);
    assert.match(curl, /--data-raw '\{"token":"\$API_TOKEN"\}'/);
  });

  it("keeps every value a secret name has held", function () {
    const env = { API_TOKEN: "old-token", ORDER_ID: "7", EMPTY_KEY: "" };
    const secrets = noteSecrets([], env);
    env.API_TOKEN = "new-token";
    noteSecrets(noteSecrets(secrets, env), env);
    assert.deepEqual(secrets, [["API_TOKEN", "old-token"], ["API_TOKEN", "new-token"]]);
    const req = { url: "http://x/?a=old-token&b=new-token" };
    assert.equal(toCurl(req, secrets), "curl 'http://x/?a=$API_TOKEN&b=$API_TOKEN'");
  });

  it("masks keys in request and response data, with no collision showing the original", function () {
    const step = { httpRequest: { url: "http://x/", method: "post", request: { body: { k1: 1, k2: { k1: 2 }, "••••••": 3, keep: 4 }, headers: { "X-k1": "a" } } } };
    const secrets = [["A_KEY", "k1"], ["B_KEY", "k2"]];
    const { request } = maskSecrets(step, secrets).httpRequest;
    assert.deepEqual(request.body, { "•••••••": 1, "••••••••": { "••••••": 2 }, "••••••": 3, keep: 4 });
    assert.deepEqual(request.headers, { "X-••••••": "a" });
    assert.deepEqual(Object.keys(step.httpRequest.request.body), ["k1", "k2", "••••••", "keep"], "the request itself is unchanged");
    assert.doesNotMatch(toCurl(step.httpRequest, secrets), /k1|k2/);
    // The step's own structure stays, whatever the secret says.
    assert.equal(maskSecrets(step, [["A_KEY", "url"]]).httpRequest.url, "http://x/");
  });

  it("tells masked keys apart without spelling out any secret", function () {
    const keys = (body, ...secrets) => Object.keys(maskSecrets({ body }, secrets.map((secret) => ["A_KEY", secret])).body);
    assert.deepEqual(keys({ "••••••": 1, alpha: 2 }, "alpha"), ["••••••", "•••••••"]);
    // Secrets that a number, or the brackets around one, would show.
    assert.deepEqual(keys({ alpha: 1, "••••••": 2 }, "alpha", "(", "2", "•••••• (2)"), ["•••••••", "••••••"]);
  });

  it("masks a report's secret values, old and new, and keeps its shape", function () {
    const step = { stepId: "s", result: "PASS", resultDescription: "Sent old-token.", httpRequest: { request: { headers: { Authorization: "old-token" } } }, outputs: { response: { body: { "new-token": "new-token", id: "7" } } } };
    const report = { result: "PASS", tests: [{ result: "PASS", steps: [step] }, { result: "SKIPPED", steps: [] }] };
    const masked = maskReport(report, [["API_TOKEN", "old-token"], ["API_TOKEN", "new-token"], ["PASS_KEY", "PASS"]]);
    assert.doesNotMatch(JSON.stringify(masked), /old-token|new-token/);
    assert.deepEqual([masked.result, masked.tests.map((t) => t.result), masked.tests[0].steps[0].result], ["PASS", ["PASS", "SKIPPED"], "PASS"]);
    assert.equal(masked.tests[0].steps[0].outputs.response.body.id, "7");
    assert.equal(step.resultDescription, "Sent old-token.");
  });

  it("needs a value for each variable a request sends, unless a condition reads it or it's a number", function () {
    const step = (url, more = {}) => ({ httpRequest: { url, request: { body: { price: "$5", note: "$NOTE" } } }, ...more });
    const spec = { openApi: [{ name: "a", descriptionPath: "$UNUSED", headers: { K: "$KEY" } }], tests: [{ steps: [step("https://x.test/$ID", { description: "$ABOUT", if: "$NOTE != ''" }), { checkLink: "$LINK" }, { runShell: "echo $SHELL_ONLY" }, { httpRequest: { openApi: { operationId: "o" } } }] }] };
    assert.deepEqual([...neededVariables(spec)].sort(), ["ID", "KEY", "LINK"]);
    // Nothing is sent from a test `runOn` limits or an unsafe step: the page skips both.
    const runOn = [{ platforms: ["windows"] }];
    const skipped = { tests: [{ runOn, steps: [step("https://x.test/$A")] }, { steps: [step("https://x.test/$B", { unsafe: true }), step("https://x.test/$C")] }] };
    assert.deepEqual([...neededVariables(skipped)], ["C", "NOTE"]);
    assert.deepEqual([...neededVariables({ runOn, tests: [{ steps: [step("https://x.test/$A")] }] })], []);
  });

  describe("toCurl", function () {
    it("quotes a method that isn't a plain word, since an OpenAPI description can name any", function () {
      assert.equal(toCurl({ url: "http://x/", method: "get; touch pwned;#" }), "curl -X 'GET; TOUCH PWNED;#' 'http://x/'");
      assert.equal(toCurl({ url: "http://x/", method: "post" }), "curl -X POST 'http://x/'");
    });

    it("puts parameters before a fragment, as the browser host sends them", function () {
      assert.equal(toCurl({ url: "http://x/orders#details", request: { parameters: { q: "active" } } }), "curl 'http://x/orders?q=active'");
    });

    it("names secrets before encoding them into the query, the JSON body, or shell quotes", function () {
      const curl = toCurl(
        { url: "http://x/a", method: "post", request: { parameters: { api_key: "a b&c" }, body: { pw: "it's\"x" } } },
        [["API_KEY", "a b&c"], ["PASSWORD", "it's\"x"]]
      );
      assert.doesNotMatch(curl, /a\+b|%26|it'/);
      assert.match(curl, /api_key=\$API_KEY/);
      assert.match(curl, /\{"pw":"\$PASSWORD"\}/);
    });

    it("names the longest overlapping secret", function () {
      assert.equal(toCurl("http://x/passw0rd", [["SHORT", "pass"], ["LONG", "passw0rd"]]), "curl 'http://x/$LONG'");
    });

    it("reads headers written as a string", function () {
      assert.equal(toCurl({ url: "http://x/", request: { headers: "Authorization: Bearer t\nX-A: 1" } }), "curl 'http://x/' \\\n  -H 'Authorization: Bearer t' \\\n  -H 'X-A: 1'");
    });

    it("adds the JSON content type the browser sends for an object body, unless one is set", function () {
      assert.equal(toCurl({ url: "http://x/", method: "post", request: { body: { a: 1 } } }), "curl -X POST 'http://x/' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{\"a\":1}'");
      assert.doesNotMatch(toCurl({ url: "http://x/", method: "post", request: { headers: { "content-type": "text/plain" }, body: { a: 1 } } }), /application\/json/);
    });

    it("writes a body as the browser sends it: text as it is, and an object as the form its content type names", function () {
      const post = (body, type) => toCurl({ url: "http://x/", method: "post", request: { ...(type ? { headers: { "Content-Type": type } } : {}), body } }, [["API_KEY", "s3 cr"]]);
      // `--data '@name'` would send the file called `name`.
      assert.match(post("@alice please review", "text/plain"), /--data-raw '@alice please review'$/);
      assert.match(post({ key: "s3 cr", list: ["a b"] }, "application/x-www-form-urlencoded"), /--data-raw 'key=\$API_KEY&list%5B%5D=a\+b'$/);
      const multipart = post({ file: "@/etc/hosts", n: 1 }, "multipart/form-data");
      assert.equal(multipart, "curl -X POST 'http://x/' \\\n  --form-string 'file=@/etc/hosts' \\\n  --form-string 'n=1'");
    });

    it("writes an empty multipart form as the browser sends it, not as no body", function () {
      const curl = toCurl({ url: "http://x/", method: "post", request: { headers: { "content-type": "multipart/form-data" }, body: {} } });
      assert.equal(curl, "curl -X POST 'http://x/' \\\n  -H 'Content-Type: multipart/form-data; boundary=empty' \\\n  --data-raw '--empty--'");
    });

    it("leaves out a GET or HEAD body, which the browser doesn't send", function () {
      assert.equal(toCurl({ url: "http://x/", request: { body: {} } }), "curl 'http://x/'");
      assert.equal(toCurl({ url: "http://x/", method: "head", request: { body: "x" } }), "curl -X HEAD 'http://x/'");
    });

    it("writes the method, URL with parameters, headers and JSON body", function () {
      const curl = toCurl({
        url: "http://localhost:8093/api/users",
        method: "post",
        request: { headers: { "Content-Type": "application/json" }, parameters: { q: "a b" }, body: { name: "O'Neil" } },
      });
      assert.equal(
        curl,
        "curl -X POST 'http://localhost:8093/api/users?q=a+b' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{\"name\":\"O'\\''Neil\"}'"
      );
    });

    it("writes a plain GET from a string step, and names secrets by variable", function () {
      assert.equal(toCurl("http://x/a"), "curl 'http://x/a'");
      const curl = toCurl({ url: "http://x/a", request: { headers: { Authorization: "Bearer s3cr3t" } } }, [["API_KEY", "s3cr3t"]]);
      assert.equal(curl, "curl 'http://x/a' \\\n  -H 'Authorization: Bearer $API_KEY'");
    });
  });

  it("lists the httpRequest steps that write (not GET, HEAD or OPTIONS)", function () {
    const spec = {
      tests: [{ steps: [{ httpRequest: "http://x/" }, { httpRequest: { url: "http://x/", method: "post" } }, { httpRequest: { url: "http://x/", method: "GET" } }, { wait: 1 }] }],
      };
    assert.deepEqual(writeSteps(spec), [{ method: "POST", url: "http://x/" }]);
  });

  it("reads a spec as YAML by its extension or its Content-Type", async function () {
    const { isYamlSource } = await import("../dist/widget/helpers.js");
    assert.equal(isYamlSource("/a/orders.arazzo.yaml", "text/plain"), true);
    assert.equal(isYamlSource("/a/spec.yml?v=2", null), true);
    assert.equal(isYamlSource("https://bucket.test/obj", "application/yaml; charset=utf-8"), true);
    assert.equal(isYamlSource("https://bucket.test/obj", "text/x-yaml"), true);
    assert.equal(isYamlSource("/a/spec.json", "application/json"), false);
    assert.equal(isYamlSource(null, null), false);
  });

  it("shows a write's URL with the reader's values filled in, leaving unknown names as written", function () {
    const spec = { tests: [{ steps: [{ httpRequest: { url: "http://x/orders/$ORDER_ID/$OTHER", method: "put" } }] }] };
    assert.deepEqual(writeSteps(spec, undefined, { ORDER_ID: "123" }), [{ method: "PUT", url: "http://x/orders/123/$OTHER" }]);
  });

  it("shows the URL a blank input really sends, and `$NAME` where the run keeps or sets it", function () {
    const write = (url, more = {}) => ({ httpRequest: { url, method: "post" }, ...more });
    const steps = [write("https://api.test/orders$NOTE?after=$CURSOR&id=$ID"), write("https://$HOST/orders"), write("$HOST/orders"), write("https://api.test/$LATER")];
    const spec = { tests: [{ steps: [...steps, { wait: 1, variables: { LATER: "$$outputs.x" } }] }] };
    const urls = writeSteps(spec, undefined, { NOTE: "", CURSOR: "", HOST: "", LATER: "", ID: "7" }).map((w) => w.url);
    assert.deepEqual(urls, ["https://api.test/orders?after=&id=7", "https://$HOST/orders", "$HOST/orders", "https://api.test/$LATER"]);
  });

  it("asks about a whole-request variable, since it can hold a write", function () {
    const spec = { tests: [{ steps: [{ httpRequest: "$REQUEST" }, { httpRequest: "http://x/$PATH" }] }] };
    assert.deepEqual(writeSteps(spec), [{ method: "", url: "$REQUEST" }]);
  });

  it("asks about an OpenAPI step by its operation's method, and about one it can't resolve", function () {
    const spec = {
      tests: [
        {
          steps: [
            { httpRequest: { openApi: { operationId: "getOrder" } } },
            { httpRequest: { openApi: { operationId: "deleteOrder" }, method: "get" } },
            { httpRequest: { openApi: { operationId: "unknown" } } },
          ],
        },
      ],
    };
    const methods = { getOrder: "get", deleteOrder: "delete" };
    assert.deepEqual(writeSteps(spec, (req) => methods[req.openApi.operationId]), [
      { method: "DELETE", url: "deleteOrder" },
      { method: "", url: "unknown" },
    ]);
  });

  it("finds an operation's method the way httpRequest picks a description", function () {
    const definitions = [
      { name: "a", definition: { paths: { "/x": { get: { operationId: "op" } } } } },
      { name: "b", definition: { paths: { "/x": { post: { operationId: "op" } } } } },
    ];
    assert.equal(operationMethod(definitions, { operationId: "op" }), "get");
    assert.equal(operationMethod(definitions, { name: "b", operationId: "op" }), "post");
    assert.equal(operationMethod(definitions, { operationId: "nope" }), undefined);
  });
});
