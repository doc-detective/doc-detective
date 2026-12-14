// RFC 6238 TOTP: SHA-1, 6 digits, 30-second step. Backs the `totp()` expression.
const STEP_MS = 30_000;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function totp(secret: string, now: number = Date.now()): string {
  const chars = String(secret).replace(/[\s=]/g, "").toUpperCase();
  let bits = "";
  for (const c of chars) bits += BASE32.indexOf(c).toString(2).padStart(5, "0");
  // Lengths of 1, 3, or 6 mod 8 can't encode whole bytes.
  if (!/^[A-Z2-7]+$/.test(chars) || bits.length < 8 || [1, 3, 6].includes(chars.length % 8)) {
    throw new Error("Couldn't generate a TOTP code: the secret isn't valid base32.");
  }
  const key = Uint8Array.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));

  const steps = BigInt(Math.floor(now / STEP_MS));
  // setBigUint64 wraps a negative counter; RFC 6238 counts from the epoch.
  if (steps < 0n || steps > 0xffffffffffffffffn) throw new RangeError("Couldn't generate a TOTP code: the time is out of range.");
  const counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, steps);
  const hmac = hmacSha1(key, counter);
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code = new DataView(hmac.buffer).getUint32(offset);
  return String((code & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

// SHA-1 and HMAC (RFC 3174, RFC 2104) in plain JS, so totp() stays synchronous
// in every host. Not for anything but TOTP: SHA-1 is broken for collisions.
function sha1(message: Uint8Array): Uint8Array {
  const padded = new Uint8Array((((message.length + 8) >> 6) + 1) << 6);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(message.length / 0x20000000));
  view.setUint32(padded.length - 4, (message.length << 3) >>> 0);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(block + i * 4);
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }
    let [a, b, c, d, e] = h;
    for (let i = 0; i < 80; i++) {
      const f =
        i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = t;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  h.forEach((word, i) => outView.setUint32(i * 4, word));
  return out;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? sha1(key) : key);
  const inner = new Uint8Array(64 + message.length);
  const outer = new Uint8Array(64 + 20);
  for (let i = 0; i < 64; i++) {
    inner[i] = block[i] ^ 0x36;
    outer[i] = block[i] ^ 0x5c;
  }
  inner.set(message, 64);
  outer.set(sha1(inner), 64);
  return sha1(outer);
}

// ponytail: fixed 3-second ceiling. A code with less than 3 s left may expire
// before the form submits, so wait for the next window. Make it configurable if
// a slow app needs longer.
// Loop, not `if`: timers run on a monotonic clock, so one can wake just before
// Date.now() crosses the boundary and leave the code in the old window.
export async function waitForFreshTotpWindow(): Promise<void> {
  let remaining: number;
  while ((remaining = STEP_MS - (Date.now() % STEP_MS)) < 3_000) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}
