import assert from "node:assert/strict";
import { collectVariables, isSecretName, maskSecrets, toCurl, writeSteps } from "../dist/widget/helpers.js";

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

    it("returns nothing for a spec without tests", function () {
      assert.deepEqual(collectVariables({}), []);
    });
  });

  it("treats key, token, secret, password and auth names as secrets", function () {
    for (const name of ["API_KEY", "token", "CLIENT_SECRET", "Password", "AUTH_HEADER"]) assert.ok(isSecretName(name), name);
    for (const name of ["BASE_URL", "USER_ID"]) assert.ok(!isSecretName(name), name);
  });

  it("masks secret values anywhere in a value, without changing the original", function () {
    const value = { headers: { Authorization: "Bearer s3cr3t" }, list: ["s3cr3t", 1], keep: "public" };
    assert.deepEqual(maskSecrets(value, ["s3cr3t", ""]), { headers: { Authorization: "Bearer ••••••" }, list: ["••••••", 1], keep: "public" });
    assert.equal(value.headers.Authorization, "Bearer s3cr3t");
  });

  describe("toCurl", function () {
    it("writes the method, URL with parameters, headers and JSON body", function () {
      const curl = toCurl({
        url: "http://localhost:8093/api/users",
        method: "post",
        request: { headers: { "Content-Type": "application/json" }, parameters: { q: "a b" }, body: { name: "O'Neil" } },
      });
      assert.equal(
        curl,
        "curl -X POST 'http://localhost:8093/api/users?q=a+b' \\\n  -H 'Content-Type: application/json' \\\n  --data '{\"name\":\"O'\\''Neil\"}'"
      );
    });

    it("writes a plain GET from a string step, and names secrets by variable", function () {
      assert.equal(toCurl("http://x/a"), "curl 'http://x/a'");
      const curl = toCurl({ url: "http://x/a", request: { headers: { Authorization: "Bearer s3cr3t" } } }, { API_KEY: "s3cr3t" });
      assert.equal(curl, "curl 'http://x/a' \\\n  -H 'Authorization: Bearer $API_KEY'");
    });
  });

  it("lists the httpRequest steps that write (not GET, HEAD or OPTIONS)", function () {
    const spec = {
      tests: [{ steps: [{ httpRequest: "http://x/" }, { httpRequest: { url: "http://x/", method: "post" } }, { httpRequest: { url: "http://x/", method: "GET" } }, { wait: 1 }] }],
      };
    assert.deepEqual(writeSteps(spec), [{ method: "POST", url: "http://x/" }]);
  });
});
