// Fixed waits the actions use. They aren't user knobs.

// Pause after a find or click while recording, so viewers can follow along.
export const RECORDING_PACE_MS = 2000;

// Pause for the page to render after a load or a scroll.
export const RENDER_SETTLE_MS = 100;

// Pause for the screen recorder to start up or to flush its output file.
export const RECORDER_SETTLE_MS = 500;

// How long a second screen capture on macOS gets to produce its first frame.
// A capture that works gets it within a few seconds (ADR 01253).
export const FIRST_FRAME_TIMEOUT_MS = 10000;
