// recordingFailureCause strips a recording failure's own lead, so an automatic
// recording's SKIP reads as one sentence (ADR 01177).
import assert from "node:assert/strict";
import { recordingFailureCause } from "../dist/core/tests/ffmpegRecorder.js";

describe("recordingFailureCause", function () {
  it("drops the lead whether the cause follows a colon or ', because'", function () {
    assert.equal(recordingFailureCause("Couldn't start recording: no ffmpeg here."), "no ffmpeg here");
    assert.equal(recordingFailureCause("Couldn't start the recording, because ffmpeg isn't available: x."), "ffmpeg isn't available: x");
    assert.equal(recordingFailureCause("Couldn't stop the recording, because it didn't start properly."), "it didn't start properly");
    assert.equal(recordingFailureCause("Couldn't save the device recording, because it returned no data."), "it returned no data");
  });
});
