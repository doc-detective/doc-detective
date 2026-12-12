// `record --stdio` (ADR 01271, 01281): one JSON request per line in, one response
// per line out, in order. Nothing else may reach `output`.
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";

export async function runStdio({
  session,
  input,
  output,
}: {
  session: { handle(request: any): Promise<any>; ready?(): object };
  input: Readable;
  output: Writable;
}): Promise<void> {
  const write = (value: any) => output.write(JSON.stringify(value) + "\n");
  // `ready` lists the spec's tests and the chosen one (ADR 01284).
  write({ event: "ready", ...session.ready?.() });
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      let request: any;
      try {
        // Windows PowerShell 5.1 pipes start with a byte order mark.
        request = JSON.parse(line.replace(/^\uFEFF/, ""));
      } catch {
        write({ id: null, ok: false, message: "Couldn't read the request: it isn't JSON." });
        continue;
      }
      const response = await session.handle(request);
      write({ id: request?.id ?? null, ...response });
      if (request?.op === "close") return;
    }
    await session.handle({ op: "close" });
  } finally {
    lines.close();
  }
}
