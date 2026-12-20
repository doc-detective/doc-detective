import assert from "node:assert/strict";
import { downloadFile } from "../dist/runtime/archiveUtils.js";

describe("archiveUtils downloadFile messages", function () {
  it("redacts a signed URL's query and credentials in a failure", async function () {
    // Past the redirect limit, downloadFile fails before any network call.
    await assert.rejects(
      downloadFile("https://user:secret@cdn.test/a.zip?X-Amz-Signature=abc", "unused", 11),
      (error) => {
        assert.match(error.message, /^Couldn't download https:\/\/cdn\.test\/a\.zip: it redirected more than 10 times\.$/);
        return true;
      }
    );
  });
});
