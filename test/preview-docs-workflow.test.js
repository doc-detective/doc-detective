import assert from "node:assert/strict";
import fs from "node:fs";
import { parse as parseYaml } from "yaml";

const file = new URL("../.github/workflows/preview-docs.yml", import.meta.url);

describe("docs preview workflow", function () {
  it("skips fork PRs, which get no FERN_TOKEN, so all-checks doesn't fail on them", function () {
    const { preview } = parseYaml(fs.readFileSync(file, "utf8")).jobs;
    assert.equal(
      preview.if,
      "github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository"
    );
  });
});
