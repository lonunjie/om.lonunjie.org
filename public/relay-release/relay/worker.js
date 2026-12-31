var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../../packages/om-home-wire/src/cbor.ts
var CborError = class extends Error {
  static {
    __name(this, "CborError");
  }
  constructor(message) {
    super(message);
    this.name = "CborError";
  }
};
var MAX_DEPTH = 8;
var MAX_ELEMENTS = 4096;
var MAX_UINT = (1n << 64n) - 1n;
var utf8 = new TextEncoder();
var utf8Strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
function head(major, n, out) {
  const v = BigInt(n);
  if (v < 0n || v > MAX_UINT) throw new CborError("integer out of range");
  const m = major << 5;
  if (v < 24n) out.push(m | Number(v));
  else if (v < 0x100n) out.push(m | 24, Number(v));
  else if (v < 0x10000n) out.push(m | 25, Number(v >> 8n), Number(v & 0xffn));
  else if (v < 0x100000000n) out.push(m | 26, ...[24n, 16n, 8n, 0n].map((s) => Number(v >> s & 0xffn)));
  else out.push(m | 27, ...[56n, 48n, 40n, 32n, 24n, 16n, 8n, 0n].map((s) => Number(v >> s & 0xffn)));
}
__name(head, "head");
function compareBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}
__name(compareBytes, "compareBytes");
function enc(v, out, depth) {
  if (depth > MAX_DEPTH) throw new CborError("nesting too deep");
  if (v === null) out.push(246);
  else if (typeof v === "boolean") out.push(v ? 245 : 244);
  else if (typeof v === "number" || typeof v === "bigint") {
    if (typeof v === "number" && !Number.isSafeInteger(v)) throw new CborError("not an integer");
    head(0, v, out);
  } else if (typeof v === "string") {
    const b = utf8.encode(v);
    head(3, b.length, out);
    for (const x of b) out.push(x);
  } else if (v instanceof Uint8Array) {
    head(2, v.length, out);
    for (const x of v) out.push(x);
  } else if (v instanceof Map) {
    const entries = [...v.entries()].map(([k, val]) => {
      const kb = [];
      enc(k, kb, depth + 1);
      return { k: Uint8Array.from(kb), val };
    });
    entries.sort((a, b) => compareBytes(a.k, b.k));
    for (let i = 1; i < entries.length; i++) {
      if (compareBytes(entries[i - 1].k, entries[i].k) === 0) throw new CborError("duplicate map key");
    }
    head(5, entries.length, out);
    for (const e of entries) {
      for (const x of e.k) out.push(x);
      enc(e.val, out, depth + 1);
    }
  } else if (Array.isArray(v)) {
    head(4, v.length, out);
    for (const x of v) enc(x, out, depth + 1);
  } else {
    throw new CborError("unsupported value");
  }
}
__name(enc, "enc");
function encode(v) {
  const out = [];
  enc(v, out, 0);
  return Uint8Array.from(out);
}
__name(encode, "encode");
function map(entries) {
  const m = /* @__PURE__ */ new Map();
  for (const [k, v] of entries) {
    if (v === void 0) continue;
    if (m.has(k)) throw new CborError("duplicate map key");
    m.set(k, v);
  }
  return m;
}
__name(map, "map");
var Reader = class {
  constructor(b) {
    this.b = b;
  }
  static {
    __name(this, "Reader");
  }
  pos = 0;
  elements = 0;
  byte() {
    const x = this.b[this.pos];
    if (x === void 0) throw new CborError("truncated");
    this.pos += 1;
    return x;
  }
  take(n) {
    if (n > this.b.length - this.pos) throw new CborError("truncated");
    const s = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return s;
  }
  arg(info) {
    if (info < 24) return BigInt(info);
    const width = info === 24 ? 1 : info === 25 ? 2 : info === 26 ? 4 : info === 27 ? 8 : 0;
    if (width === 0) throw new CborError("indefinite or reserved length");
    let v = 0n;
    for (const x of this.take(width)) v = v << 8n | BigInt(x);
    const min = width === 1 ? 24n : width === 2 ? 0x100n : width === 4 ? 0x10000n : 0x100000000n;
    if (v < min) throw new CborError("non-shortest integer");
    return v;
  }
  length(info) {
    const n = this.arg(info);
    if (n > BigInt(this.b.length)) throw new CborError("length exceeds input");
    return Number(n);
  }
  value(depth) {
    if (depth > MAX_DEPTH) throw new CborError("nesting too deep");
    this.elements += 1;
    if (this.elements > MAX_ELEMENTS) throw new CborError("too many elements");
    const ib = this.byte();
    const major = ib >> 5;
    const info = ib & 31;
    switch (major) {
      case 0: {
        const n = this.arg(info);
        return n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n;
      }
      case 2:
        return this.take(this.length(info)).slice();
      case 3: {
        try {
          return utf8Strict.decode(this.take(this.length(info)));
        } catch {
          throw new CborError("invalid utf-8");
        }
      }
      case 4: {
        const n = this.length(info);
        const a = [];
        for (let i = 0; i < n; i++) a.push(this.value(depth + 1));
        return a;
      }
      case 5: {
        const n = this.length(info);
        const m = /* @__PURE__ */ new Map();
        let prev;
        for (let i = 0; i < n; i++) {
          const start = this.pos;
          const k = this.value(depth + 1);
          if (typeof k !== "number" && typeof k !== "string") throw new CborError("map keys must be unsigned integers or text");
          const kb = this.b.subarray(start, this.pos);
          if (prev !== void 0 && compareBytes(prev, kb) >= 0) throw new CborError("map keys not sorted or duplicated");
          prev = kb;
          m.set(k, this.value(depth + 1));
        }
        return m;
      }
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new CborError("unsupported simple value or float");
      default:
        throw new CborError(major === 1 ? "negative integers are not used" : "tags are not used");
    }
  }
};
function decode(bytes) {
  const r = new Reader(bytes);
  const v = r.value(0);
  if (r.pos !== bytes.length) throw new CborError("trailing bytes");
  return v;
}
__name(decode, "decode");

// ../../packages/om-home-wire/src/bytes.ts
var HEX = "0123456789abcdef";
function toHex(b) {
  let s = "";
  for (const x of b) s += HEX.charAt(x >> 4) + HEX.charAt(x & 15);
  return s;
}
__name(toHex, "toHex");
function fromHex(s) {
  if (s.length % 2 !== 0 || !/^[0-9a-f]*$/.test(s)) throw new Error("bad hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}
__name(fromHex, "fromHex");
function toBase64Url(b) {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
__name(toBase64Url, "toBase64Url");
function fromBase64Url(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("bad base64url");
  const bin = atob(s.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - s.length % 4) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
__name(fromBase64Url, "fromBase64Url");
function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
__name(concat, "concat");
function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return d === 0;
}
__name(equalBytes, "equalBytes");
async function sha256(...parts) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", concat(...parts)));
}
__name(sha256, "sha256");
function utf82(s) {
  return new TextEncoder().encode(s);
}
__name(utf82, "utf8");

// ../../packages/om-home-wire/src/version.ts
var API_MAJOR = 1;

// ../../packages/om-home-wire/src/fields.ts
var Obj = class _Obj {
  static {
    __name(this, "Obj");
  }
  m;
  used = /* @__PURE__ */ new Set();
  constructor(v) {
    if (!(v instanceof Map)) throw new CborError("expected a map");
    this.m = v;
  }
  take(k) {
    this.used.add(k);
    return this.m.get(k);
  }
  /** The value at `k` (marked as read), for structures the typed accessors do not cover. */
  raw(k) {
    return this.take(k);
  }
  has(k) {
    return this.m.has(k);
  }
  uint(k) {
    const v = this.take(k);
    if (typeof v !== "number") throw new CborError(`field ${String(k)}: expected an unsigned integer`);
    return v;
  }
  optUint(k) {
    return this.m.has(k) ? this.uint(k) : void 0;
  }
  bool(k) {
    const v = this.take(k);
    if (typeof v !== "boolean") throw new CborError(`field ${String(k)}: expected a boolean`);
    return v;
  }
  optBool(k) {
    return this.m.has(k) ? this.bool(k) : void 0;
  }
  bytes(k, min, max) {
    const v = this.take(k);
    if (!(v instanceof Uint8Array) || v.length < min || v.length > max) throw new CborError(`field ${String(k)}: expected ${String(min)}..${String(max)} bytes`);
    return v;
  }
  optBytes(k, min, max) {
    return this.m.has(k) ? this.bytes(k, min, max) : void 0;
  }
  text(k, min, max) {
    const v = this.take(k);
    if (typeof v !== "string" || v.length < min || v.length > max) throw new CborError(`field ${String(k)}: expected text of ${String(min)}..${String(max)}`);
    return v;
  }
  optText(k, min, max) {
    return this.m.has(k) ? this.text(k, min, max) : void 0;
  }
  /** An array whose every element is a byte string of `min..max` bytes; `1..n` items unless `allowEmpty`. */
  byteList(k, minItems, maxItems, min, max) {
    const v = this.take(k);
    if (!Array.isArray(v) || v.length < minItems || v.length > maxItems) throw new CborError(`field ${String(k)}: expected ${String(minItems)}..${String(maxItems)} items`);
    return v.map((x) => {
      if (!(x instanceof Uint8Array) || x.length < min || x.length > max) throw new CborError(`field ${String(k)}: bad item`);
      return x;
    });
  }
  optByteList(k, minItems, maxItems, min, max) {
    return this.m.has(k) ? this.byteList(k, minItems, maxItems, min, max) : void 0;
  }
  optTextList(k, minItems, maxItems, min, max) {
    if (!this.m.has(k)) return void 0;
    const v = this.take(k);
    if (!Array.isArray(v) || v.length < minItems || v.length > maxItems) throw new CborError(`field ${String(k)}: expected ${String(minItems)}..${String(maxItems)} items`);
    return v.map((x) => {
      if (typeof x !== "string" || x.length < min || x.length > max) throw new CborError(`field ${String(k)}: bad item`);
      return x;
    });
  }
  /** An array of maps (each wrapped for field access), `0..maxItems` items. */
  mapList(k, maxItems) {
    const v = this.take(k);
    if (!Array.isArray(v) || v.length > maxItems) throw new CborError(`field ${String(k)}: expected at most ${String(maxItems)} maps`);
    return v.map((x) => new _Obj(x));
  }
  /** `digest = {0: hash-alg(1 = sha-256), 1: bstr .size 32}` (spec/cddl/common.cddl). */
  digest(k) {
    const d = new _Obj(this.take(k) ?? null);
    if (d.uint(0) !== 1) throw new CborError(`field ${String(k)}: unsupported hash algorithm`);
    const h = d.bytes(1, 32, 32);
    d.done();
    return h;
  }
  /** Optional key 23 `extensions` (never empty when present); accepted and bounded, not interpreted. */
  optExtensions() {
    if (!this.m.has(23)) return;
    const v = this.take(23);
    if (!(v instanceof Map) || v.size < 1 || v.size > 16) throw new CborError("bad extensions");
  }
  /** Rejects any key the caller did not read. */
  done() {
    for (const k of this.m.keys()) if (!this.used.has(k)) throw new CborError(`unknown field ${String(k)}`);
  }
};

// ../../packages/om-home-wire/src/errors.ts
var HOME_ERROR_CODES = {
  invalid_request: 1,
  unsupported_version: 2,
  unauthorized: 3,
  revoked: 4,
  expired: 5,
  not_found: 6,
  stale_generation: 7,
  invalid_signature: 8,
  quota: 9,
  rate_limited: 10,
  retryable: 11,
  moved: 12,
  payload_too_large: 13,
  policy_denied: 14,
  admission_denied: 15,
  spent_token: 16
};
var RETRYABLE = /* @__PURE__ */ new Set(["rate_limited", "retryable"]);
var NAME_OF = new Map(Object.entries(HOME_ERROR_CODES).map(([n, c]) => [c, n]));
var isRetryable = /* @__PURE__ */ __name((name) => RETRYABLE.has(name), "isRetryable");
var HTTP_STATUS = {
  invalid_request: 400,
  unsupported_version: 400,
  unauthorized: 401,
  revoked: 403,
  expired: 410,
  not_found: 404,
  stale_generation: 409,
  invalid_signature: 422,
  quota: 429,
  rate_limited: 429,
  retryable: 503,
  moved: 410,
  payload_too_large: 413,
  policy_denied: 403,
  admission_denied: 403,
  spent_token: 409
};
var HomeError = class extends Error {
  constructor(errorName, options = {}) {
    super(errorName);
    this.errorName = errorName;
    this.options = options;
    this.name = "HomeError";
  }
  static {
    __name(this, "HomeError");
  }
};
function quotaDetail(cls, hard) {
  return encode(map([[0, cls], [1, hard]]));
}
__name(quotaDetail, "quotaDetail");
function encodeHomeError(e) {
  const retryable = isRetryable(e.errorName);
  const retryAfter = retryable ? e.options.retryAfterSeconds : void 0;
  return encode(map([
    [0, API_MAJOR],
    [1, HOME_ERROR_CODES[e.errorName]],
    [2, e.options.hint],
    [3, retryAfter],
    [4, e.options.detail]
  ]));
}
__name(encodeHomeError, "encodeHomeError");

// ../../packages/om-home-wire/src/bodies.ts
var ID = 16;
var CAP_MIN = 16;
var CAP_MAX = 96;
function open(bytes) {
  const o = new Obj(decode(bytes));
  if (o.uint(0) !== API_MAJOR) throw new CborError("unsupported api major");
  return o;
}
__name(open, "open");
var encodeDepositRequest = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, r.requestId], [2, r.cap], [3, r.envelope], [4, r.expiresAt]])), "encodeDepositRequest");
function decodeDepositRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const cap = o.bytes(2, CAP_MIN, CAP_MAX);
  const envelope = o.bytes(3, 1, 262144);
  const expiresAt = o.optUint(4);
  o.done();
  return { requestId, cap, envelope, ...expiresAt === void 0 ? {} : { expiresAt } };
}
__name(decodeDepositRequest, "decodeDepositRequest");
var encodeDepositReceipt = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, r.itemId], [2, r.seq]])), "encodeDepositReceipt");
function decodeDrainRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const cap = o.bytes(2, CAP_MIN, CAP_MAX);
  const after = o.optUint(3);
  o.done();
  return { requestId, cap, ...after === void 0 ? {} : { after } };
}
__name(decodeDrainRequest, "decodeDrainRequest");
function encodeDrainResponse(r) {
  const items = r.items.map((i) => map([[0, i.id], [1, i.bytes], [2, i.seq]]));
  return encode(map([[0, API_MAJOR], [1, items], [2, r.next]]));
}
__name(encodeDrainResponse, "encodeDrainResponse");
function decodeAckRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const cap = o.bytes(2, CAP_MIN, CAP_MAX);
  const itemIds = o.byteList(3, 1, 256, ID, ID);
  o.done();
  return { requestId, cap, itemIds };
}
__name(decodeAckRequest, "decodeAckRequest");
function decodeRotateRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const cap = o.bytes(2, CAP_MIN, CAP_MAX);
  o.done();
  return { requestId, cap };
}
__name(decodeRotateRequest, "decodeRotateRequest");
var encodeRotateResponse = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, r.receiveCap], [2, r.depositCap], [3, r.overlapUntil]])), "encodeRotateResponse");
function decodeMintRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const label = o.bytes(2, 0, 64);
  const ttlSeconds = o.optUint(3);
  const maxItems = o.optUint(4);
  o.done();
  return { requestId, label, ...ttlSeconds === void 0 ? {} : { ttlSeconds }, ...maxItems === void 0 ? {} : { maxItems } };
}
__name(decodeMintRequest, "decodeMintRequest");
function decodeQueueRetireRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  o.done();
  return { requestId };
}
__name(decodeQueueRetireRequest, "decodeQueueRetireRequest");
var encodeDepositCapabilityRecord = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, r.id], [2, r.cap], [3, r.expiresAt]])), "encodeDepositCapabilityRecord");
function decodeQueueCreate(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const receiveCap = o.bytes(2, CAP_MIN, CAP_MAX);
  const depositCap = o.bytes(3, CAP_MIN, CAP_MAX);
  const adminCap = o.optBytes(4, CAP_MIN, CAP_MAX);
  o.done();
  return { requestId, receiveCap, depositCap, ...adminCap === void 0 ? {} : { adminCap } };
}
__name(decodeQueueCreate, "decodeQueueCreate");
function decodeKeyFetchGrant(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const caps = o.byteList(2, 1, 8, CAP_MIN, CAP_MAX);
  o.done();
  return { requestId, caps };
}
__name(decodeKeyFetchGrant, "decodeKeyFetchGrant");
function decodeKeyFetch(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const cap = o.bytes(2, CAP_MIN, CAP_MAX);
  const devices2 = o.byteList(3, 1, 64, 16, 64);
  o.done();
  return { requestId, cap, devices: devices2 };
}
__name(decodeKeyFetch, "decodeKeyFetch");
var encodeKeyFetchResponse = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, [...r.items]]])), "encodeKeyFetchResponse");
function decodeKeyFetchResponse(b) {
  const o = open(b);
  const items = o.byteList(1, 0, 400, 1, 262144);
  o.done();
  return { items };
}
__name(decodeKeyFetchResponse, "decodeKeyFetchResponse");
function decodeKeyPublish(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const bundle = o.bytes(2, 1, 65536);
  const opks = o.byteList(3, 0, 100, 1, 8192);
  const pqopks = o.byteList(4, 0, 100, 1, 8192);
  o.done();
  return { requestId, bundle, opks, pqopks };
}
__name(decodeKeyPublish, "decodeKeyPublish");
function decodeDescriptorPut(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const body2 = o.bytes(2, 1, 32768);
  const expiresAt = o.uint(3);
  o.done();
  return { requestId, body: body2, expiresAt };
}
__name(decodeDescriptorPut, "decodeDescriptorPut");
var encodeDescriptorGet = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, r.body], [2, r.expiresAt]])), "encodeDescriptorGet");
function decodeIntroTicketRequest(b) {
  const o = open(b);
  const requestId = o.bytes(1, ID, ID);
  const params = o.bytes(2, 1, 512);
  const count2 = o.optUint(3);
  o.done();
  return { requestId, params, ...count2 === void 0 ? {} : { count: count2 } };
}
__name(decodeIntroTicketRequest, "decodeIntroTicketRequest");
function decodeTicketParams(b) {
  const o = new Obj(decode(b));
  const ttlSeconds = o.uint(0);
  const maxUses = o.uint(1);
  const payloadLimitBytes = o.uint(2);
  const allowAttachments = o.optBool(3);
  const allowCalls = o.optBool(4);
  const ticketId = o.optBytes(5, 16, 16);
  o.done();
  return { ttlSeconds, maxUses, payloadLimitBytes, ...allowAttachments === void 0 ? {} : { allowAttachments }, ...allowCalls === void 0 ? {} : { allowCalls }, ...ticketId === void 0 ? {} : { ticketId } };
}
__name(decodeTicketParams, "decodeTicketParams");
var encodeIntroductionTicket = /* @__PURE__ */ __name((t) => encode(map([[0, 15], [1, 1], [2, t.ticketId], [3, t.serviceBinding], [4, t.expiresAt], [5, t.maxUses], [6, t.payloadLimitBytes], [7, t.allowAttachments], [8, t.allowCalls], [9, t.nonce]])), "encodeIntroductionTicket");
var encodeTicketList = /* @__PURE__ */ __name((tickets) => encode(map([[0, API_MAJOR], [1, tickets.map((t) => encodeIntroductionTicket(t))]])), "encodeTicketList");
var decodeIntroDrainRequest = decodeDrainRequest;
var WAKE_SUBPROTOCOL = "om.relay.wake.v1";
var WAKE_LABEL_PREFIX = "om.q.";
var WAKE_PING = "ping";
var WAKE_PONG = "pong";
var WAKE_CLOSE = { badFrame: 4400, unauthorized: 4401, authTimeout: 4408, superseded: 4409, tooMany: 4429 };
var WAKE_AUTH_SECONDS = 10;
var WAKE_FRAME_MAX = 256;
function parseWakeProtocols(header) {
  if (header === null) return void 0;
  const parts = header.split(",").map((x) => x.trim());
  if (!parts.includes(WAKE_SUBPROTOCOL)) return void 0;
  const labels = parts.filter((x) => x.startsWith(WAKE_LABEL_PREFIX));
  const label = labels[0];
  if (labels.length !== 1 || label === void 0) return void 0;
  const hex4 = label.slice(WAKE_LABEL_PREFIX.length);
  if (!/^[0-9a-f]{32}$/.test(hex4)) return void 0;
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(hex4.slice(2 * i, 2 * i + 2), 16);
  return { queueId: out };
}
__name(parseWakeProtocols, "parseWakeProtocols");
function decodeWakeAuth(b) {
  const o = open(b);
  const cap = o.bytes(1, CAP_MIN, CAP_MAX);
  const share = o.optUint(2);
  if (share !== void 0 && share !== 1) throw new CborError("unknown wake share value");
  o.done();
  return { cap, ...share === void 0 ? {} : { share: true } };
}
__name(decodeWakeAuth, "decodeWakeAuth");
function decodePresenceRequest(b) {
  const o = open(b);
  const cap = o.bytes(1, CAP_MIN, CAP_MAX);
  o.done();
  return { cap };
}
__name(decodePresenceRequest, "decodePresenceRequest");
var encodePresenceResponse = /* @__PURE__ */ __name((p) => encode(map([[0, API_MAJOR], [1, p.state === "none" ? 0 : p.state === "online" ? 1 : 2], [2, p.state === "seen" ? p.at : void 0]])), "encodePresenceResponse");
var encodeWakeEvent = /* @__PURE__ */ __name((e) => encode(map([[0, API_MAJOR], [1, e.kind === "ready" ? 1 : 2], [2, e.seq]])), "encodeWakeEvent");
var ADMISSION_HEADER = "om-admission";
async function admissionHash(secret) {
  const h = await sha256(utf82("OM-RELAY-ADMISSION-v1"), secret);
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}
__name(admissionHash, "admissionHash");

// ../../packages/om-home-wire/src/sealed.ts
var PROFILE1_CIPHERTEXT_LENGTHS = [1040, 4112, 16400, 65552, 131088];
var PROFILE1_HPKE_ENC_LENGTH = 1120;
function parseDeposit(bytes) {
  const o = new Obj(decode(bytes));
  const type = o.uint(0);
  if (o.uint(1) !== 1) throw new CborError("unsupported object version");
  if (type === 23) {
    const cryptoProfile = o.uint(2);
    if (cryptoProfile < 1 || cryptoProfile > 65535) throw new CborError("crypto profile out of range");
    const deliveryKeyId = o.bytes(3, 16, 16);
    const deliveryId = o.bytes(4, 16, 16);
    const enc3 = o.bytes(5, 32, 2048);
    const ct = o.bytes(6, 17, 131088);
    const expiresAt = o.uint(7);
    o.optExtensions();
    o.done();
    if (cryptoProfile === 1 && (enc3.length !== PROFILE1_HPKE_ENC_LENGTH || !PROFILE1_CIPHERTEXT_LENGTHS.includes(ct.length))) throw new CborError("profile-1 lengths");
    return { kind: "sealed", cryptoProfile, deliveryKeyId, deliveryId, expiresAt };
  }
  if (type === 19) {
    const ticketId = o.bytes(2, 16, 16);
    o.digest(3);
    const profile = o.uint(4);
    if (profile < 1 || profile > 65535) throw new CborError("crypto profile out of range");
    o.bytes(5, 32, 2048);
    o.bytes(6, 17, 65552);
    o.optBytes(7, 1, 4096);
    o.optExtensions();
    o.done();
    return { kind: "message_request", ticketId };
  }
  throw new CborError("not a SealedDeliveryEnvelope or MessageRequest");
}
__name(parseDeposit, "parseDeposit");
function encodeDoorbell(random, expiresAt) {
  return encode(map([[0, 23], [1, 1], [2, 1], [3, random(16)], [4, random(16)], [5, random(PROFILE1_HPKE_ENC_LENGTH)], [6, random(PROFILE1_CIPHERTEXT_LENGTHS[0] ?? 1040)], [7, expiresAt]]));
}
__name(encodeDoorbell, "encodeDoorbell");

// ../../packages/om-home-wire/src/bundle.ts
function readBundleFacts(bundle) {
  try {
    const outer = new Obj(decode(bundle));
    const body2 = outer.bytes(1, 1, 65536);
    const inner = decode(body2);
    if (!(inner instanceof Map)) return void 0;
    const m = inner;
    const [type, deviceId, generation, expiresAt] = [m.get(0), m.get(2), m.get(6), m.get(13)];
    if (type !== 9 || !(deviceId instanceof Uint8Array) || typeof generation !== "number" || typeof expiresAt !== "number") return void 0;
    return { deviceId, generation, expiresAt };
  } catch {
    return void 0;
  }
}
__name(readBundleFacts, "readBundleFacts");

// ../../packages/om-home-wire/src/blob.ts
var BLOB_CIPHERTEXT_LABEL = "OM-BLOB-CIPHERTEXT-HASH-v1";
var BLOB_DIGEST_HEADER = "om-ciphertext-digest";
var ID2 = 16;
var CAP_MIN2 = 32;
var CAP_MAX2 = 96;
var BLOB_WIRE_MAX = 16 * 1024 * 1024;
function bstrHead(n) {
  if (n < 24) return Uint8Array.of(64 | n);
  if (n < 256) return Uint8Array.of(88, n);
  if (n < 65536) return Uint8Array.of(89, n >> 8, n & 255);
  if (n < 4294967296) return Uint8Array.of(90, n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255);
  throw new CborError("blob too large");
}
__name(bstrHead, "bstrHead");
async function blobCiphertextDigest(ciphertext) {
  return sha256(Uint8Array.of(130), encode(BLOB_CIPHERTEXT_LABEL), bstrHead(ciphertext.length), ciphertext);
}
__name(blobCiphertextDigest, "blobCiphertextDigest");
function parseBlobDigestHeader(value) {
  if (value === null) return void 0;
  try {
    const d = fromBase64Url(value.trim());
    return d.length === 32 ? d : void 0;
  } catch {
    return void 0;
  }
}
__name(parseBlobDigestHeader, "parseBlobDigestHeader");
var blobLocatorPattern = /^[0-9a-f]{32}$/;
function decodeBlobPutRequest(b) {
  const o = new Obj(decode(b));
  if (o.uint(0) !== API_MAJOR) throw new CborError("unsupported api major");
  const requestId = o.bytes(1, ID2, ID2);
  const cap = o.bytes(2, CAP_MIN2, CAP_MAX2);
  const ciphertext = o.bytes(3, 1, BLOB_WIRE_MAX);
  const retentionSeconds = o.optUint(4);
  o.done();
  return { requestId, cap, ciphertext, ...retentionSeconds === void 0 ? {} : { retentionSeconds } };
}
__name(decodeBlobPutRequest, "decodeBlobPutRequest");
var encodeBlobPutResponse = /* @__PURE__ */ __name((r) => encode(map([[0, API_MAJOR], [1, r.readCap], [2, r.digest], [3, r.expiresAt]])), "encodeBlobPutResponse");

// ../../packages/om-home-wire/src/usage.ts
var USAGE_FEATURE = "om.relay.usage.v1";
var USAGE_PATH = "/v1/relay/usage";

// ../../packages/om-home-wire/src/release.ts
var RELEASE_FEATURE = "om.relay.release.v1";
var RELEASE_PATH = "/v1/relay/release";
var releaseBody = /* @__PURE__ */ __name((version2) => ({ version: version2 }), "releaseBody");

// ../../packages/om-home-wire/src/devices.ts
var DEVICES_FEATURE = "om.devices.v1";
var DEVICES_PATH = "/v1/devices";
var MAX_DEVICE_ADMISSIONS = 16;
var HASH = /^[0-9a-f]{64}$/;
var isAdmissionHash = /* @__PURE__ */ __name((v) => typeof v === "string" && HASH.test(v), "isAdmissionHash");

// ../../packages/om-home-wire/src/media-settings.ts
var MEDIA_SETTINGS_PATH = "/v1/media/settings";
var MEDIA_GB_PER_USD = 20;
var MEDIA_LIMIT_USD_MAX = 1e4;
var isCount = /* @__PURE__ */ __name((v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0, "isCount");
function parseMediaSettings(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return void 0;
  const o = raw;
  if (Object.keys(o).some((k) => k !== "past_allowance" && k !== "monthly_limit_usd")) return void 0;
  const choice = o["past_allowance"];
  const limit = o["monthly_limit_usd"] ?? 0;
  if (choice === "end") return limit === 0 ? { pastAllowance: "end", monthlyLimitUsd: 0 } : void 0;
  if (choice === "pay" && isCount(limit) && limit >= 1 && limit <= MEDIA_LIMIT_USD_MAX) return { pastAllowance: "pay", monthlyLimitUsd: limit };
  return void 0;
}
__name(parseMediaSettings, "parseMediaSettings");
var mediaSettingsBody = /* @__PURE__ */ __name((s) => s.pastAllowance === "end" ? { past_allowance: "end" } : { past_allowance: "pay", monthly_limit_usd: s.monthlyLimitUsd }, "mediaSettingsBody");
var mediaSettingsStateBody = /* @__PURE__ */ __name((s) => ({
  ...mediaSettingsBody(s),
  used_bytes: s.usedBytes,
  budget_bytes: s.budgetBytes,
  resets_at: s.resetsAt
}), "mediaSettingsStateBody");
var mediaBudgetWith = /* @__PURE__ */ __name((baseBytes, s) => baseBytes + (s.pastAllowance === "pay" ? s.monthlyLimitUsd * MEDIA_GB_PER_USD * 1e9 : 0), "mediaBudgetWith");

// ../../packages/om-home-wire/src/recovery.ts
var RECOVERY_FEATURE = "om.recovery.store.v1";
var RECOVERY_RECORD_MAX_BYTES = 1048576;
var RECOVERY_SIGNED_OBJECT_MAX_BYTES = 16384;
var RECOVERY_CAP_BYTES = 32;
var REQUEST_ID_HEADER = "om-request-id";
var ID3 = 16;
var LABEL_LOCATOR = "OM-RECOVERY-RECORD-LOCATOR-v1";
var LABEL_INBOX = "OM-RECOVERY-INBOX-ID-v2";
var LABEL_REQUEST = "OM-RECOVERY-REQUEST-HASH-v1";
function open2(bytes) {
  const o = new Obj(decode(bytes));
  if (o.uint(0) !== API_MAJOR) throw new CborError("unsupported api major");
  return o;
}
__name(open2, "open");
var dsHashValue = /* @__PURE__ */ __name(async (label, body2) => sha256(encode([label, body2])), "dsHashValue");
var recoveryLocator = /* @__PURE__ */ __name((readCap) => dsHashValue(LABEL_LOCATOR, readCap), "recoveryLocator");
var recoveryInboxId = /* @__PURE__ */ __name((accountId, recoveryEpoch) => dsHashValue(LABEL_INBOX, encode([accountId, recoveryEpoch])), "recoveryInboxId");
var recoveryRequestDigest = /* @__PURE__ */ __name((requestBody) => dsHashValue(LABEL_REQUEST, requestBody), "recoveryRequestDigest");
function decodeRecordPut(b) {
  const o = open2(b);
  const requestId = o.bytes(1, ID3, ID3);
  const envelope = o.bytes(2, 1, RECOVERY_RECORD_MAX_BYTES);
  o.done();
  return { requestId, envelope };
}
__name(decodeRecordPut, "decodeRecordPut");
var encodeRecordGetResponse = /* @__PURE__ */ __name((envelope) => encode(map([[0, API_MAJOR], [1, envelope]])), "encodeRecordGetResponse");
function checkRecordEnvelope(b) {
  if (b.length > RECOVERY_RECORD_MAX_BYTES) throw new CborError("envelope too large");
  const o = new Obj(decode(b));
  if (o.uint(0) !== 35 || o.uint(1) !== 1) throw new CborError("not a RecoveryRecordEnvelope");
  const profile = o.uint(2);
  if (profile < 1 || profile > 65535) throw new CborError("profile id");
  o.bytes(3, 12, 12);
  o.bytes(4, 16400, 1048016);
  o.optExtensions();
  o.done();
}
__name(checkRecordEnvelope, "checkRecordEnvelope");
function signedParts(bytes) {
  if (bytes.length < 1 || bytes.length > RECOVERY_SIGNED_OBJECT_MAX_BYTES) throw new CborError("signed object size");
  const o = new Obj(decode(bytes));
  const body2 = o.bytes(1, 1, RECOVERY_SIGNED_OBJECT_MAX_BYTES);
  const sigs = o.mapList(2, 16);
  if (sigs.length < 1) throw new CborError("no signatures");
  o.done();
  return body2;
}
__name(signedParts, "signedParts");
function checkSignedRequest(bytes) {
  const body2 = signedParts(bytes);
  const o = new Obj(decode(body2));
  if (o.uint(0) !== 4 || o.uint(1) !== 1) throw new CborError("not a RecoveryRequest");
  const accountId = o.bytes(2, 32, 32);
  const recoveryEpoch = o.uint(3);
  o.bytes(4, 16, 16);
  o.digest(5);
  o.digest(6);
  o.bytes(7, 16, 16);
  o.optExtensions();
  o.done();
  return { accountId, recoveryEpoch, body: body2 };
}
__name(checkSignedRequest, "checkSignedRequest");
function checkSignedVeto(bytes) {
  const body2 = signedParts(bytes);
  const o = new Obj(decode(body2));
  if (o.uint(0) !== 5 || o.uint(1) !== 1) throw new CborError("not a RecoveryVeto");
  const accountId = o.bytes(2, 32, 32);
  const recoveryEpoch = o.uint(3);
  const requestDigest = o.digest(4);
  o.optExtensions();
  o.done();
  return { accountId, recoveryEpoch, requestDigest, body: body2 };
}
__name(checkSignedVeto, "checkSignedVeto");
function decodeFanout(b) {
  const o = open2(b);
  const requestId = o.bytes(1, ID3, ID3);
  const signed = o.bytes(2, 1, RECOVERY_SIGNED_OBJECT_MAX_BYTES);
  o.done();
  return { requestId, signed };
}
__name(decodeFanout, "decodeFanout");
function decodeInboxRegister(b) {
  const o = open2(b);
  const requestId = o.bytes(1, ID3, ID3);
  const cap = o.bytes(2, 16, 96);
  o.done();
  return { requestId, cap };
}
__name(decodeInboxRegister, "decodeInboxRegister");
var INBOX_DRAIN_PAGE_MAX = 16;
function decodeInboxDrain(b) {
  const o = open2(b);
  const requestId = o.bytes(1, ID3, ID3);
  const cap = o.bytes(2, 16, 96);
  const pageSize = o.optUint(3);
  if (pageSize !== void 0 && (pageSize < 1 || pageSize > INBOX_DRAIN_PAGE_MAX)) throw new CborError("page size");
  o.done();
  return { requestId, cap, ...pageSize === void 0 ? {} : { pageSize } };
}
__name(decodeInboxDrain, "decodeInboxDrain");
function encodeInboxDrainResponse(r) {
  const items = r.items.map((i) => map([[0, i.id], [1, i.kind], [2, i.bytes]]));
  return encode(map([[0, API_MAJOR], [1, items], [2, r.cursor]]));
}
__name(encodeInboxDrainResponse, "encodeInboxDrainResponse");
function decodeInboxAck(b) {
  const o = open2(b);
  const requestId = o.bytes(1, ID3, ID3);
  const cap = o.bytes(2, 16, 96);
  const itemIds = o.byteList(3, 1, INBOX_DRAIN_PAGE_MAX, ID3, ID3);
  o.done();
  return { requestId, cap, itemIds };
}
__name(decodeInboxAck, "decodeInboxAck");
var encodeVetoList = /* @__PURE__ */ __name((vetoes) => encode(map([[0, API_MAJOR], [1, [...vetoes]]])), "encodeVetoList");

// ../../packages/om-home-wire/src/push.ts
var PUSH_FEATURE = "om.relay.push.v1";
var PUSH_GUEST_FEATURE = "om.relay.push.guest.v1";
var PUSH_PATHS = { key: "/v1/push/key", subscription: "/v1/push/subscription" };
var PUSH_LIMITS = {
  /** Devices that may be registered for one mailbox. */
  perQueue: 4,
  /** Registrations in the whole Home. */
  perHome: 64,
  /** A registration lapses after this long unless the device registers again (the client does at each start). */
  lifetimeSeconds: 30 * 24 * 3600,
  /** At most one push per registration in this window; arrivals inside it are covered by the first one's notice. */
  minIntervalSeconds: 30,
  /** At most this many pushes per registration per UTC day. */
  perDay: 100,
  /** How long the push service may hold an undelivered wake (the TTL header). */
  ttlSeconds: 3600
};
var SERVICE_SUFFIXES = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
var MAX_ENDPOINT = 512;
function checkPushEndpoint(endpoint, extra = []) {
  const no = { ok: false };
  if (endpoint.length === 0 || endpoint.length > MAX_ENDPOINT) return no;
  let u;
  try {
    u = new URL(endpoint);
  } catch {
    return no;
  }
  if (u.username !== "" || u.password !== "" || u.hash !== "" || endpoint.includes("#")) return no;
  for (const e of extra) {
    const x = e.trim();
    if (x === "") continue;
    if (x.includes("://") ? x === u.origin : u.protocol === "https:" && u.port === "" && u.hostname === x.toLowerCase()) return { ok: true };
  }
  if (u.protocol !== "https:" || u.port !== "") return no;
  const host = u.hostname.toLowerCase();
  if (host.startsWith("[") || /^[0-9.]+$/.test(host)) return no;
  return SERVICE_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`)) ? { ok: true } : no;
}
__name(checkPushEndpoint, "checkPushEndpoint");
function parsePushRequest(text2) {
  let v;
  try {
    v = JSON.parse(text2);
  } catch {
    return void 0;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return void 0;
  const keys = Object.keys(v);
  const e = v["endpoint"];
  return keys.length === 1 && typeof e === "string" && e.length > 0 ? e : void 0;
}
__name(parsePushRequest, "parsePushRequest");
async function pushSubscriptionId(endpoint) {
  return toHex((await sha256(new TextEncoder().encode(endpoint))).slice(0, 16));
}
__name(pushSubscriptionId, "pushSubscriptionId");

// ../../packages/om-home-wire/src/media.ts
var MEDIA_FEATURE = "om.media.turn.v1";
var MEDIA_TURN_PATH = "/v1/media/turn";
var MEDIA_MAX_LEASE_SECONDS = 600;
var MEDIA_MAX_REPLY_BYTES = 4096;
var fields = /* @__PURE__ */ __name((value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0, "fields");
function urls(value, scheme) {
  if (!Array.isArray(value) || value.length > 8) return void 0;
  const pattern = scheme === "stun" ? /^stuns?:(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::[0-9]{1,5})?$/i : /^turns?:(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::[0-9]{1,5})?(?:\?transport=(?:udp|tcp))?$/i;
  const result = [];
  for (const url of value) {
    if (typeof url !== "string" || url.length > 256 || !pattern.test(url)) return void 0;
    result.push(url);
  }
  return result;
}
__name(urls, "urls");
function parseMediaCapabilities(value) {
  const stun = urls(fields(value)?.["stun_urls"], "stun");
  return stun === void 0 ? void 0 : { stun_urls: stun };
}
__name(parseMediaCapabilities, "parseMediaCapabilities");
function parseTurnLease(value, nowSeconds2) {
  const doc = fields(value);
  const servers = urls(doc?.["urls"], "turn");
  const username = doc?.["username"];
  const credential = doc?.["credential"];
  const expires = doc?.["expires_at"];
  if (!servers?.length || typeof username !== "string" || typeof credential !== "string" || !/^[!-~]{1,256}$/.test(username) || !/^[!-~]{1,256}$/.test(credential) || typeof expires !== "number" || !Number.isSafeInteger(expires) || expires <= nowSeconds2 || expires > nowSeconds2 + MEDIA_MAX_LEASE_SECONDS) return void 0;
  return { urls: servers, username, credential, expires_at: expires };
}
__name(parseTurnLease, "parseTurnLease");
function decodeTurnRequest(bytes) {
  const body2 = new Obj(decode(bytes));
  if (body2.uint(0) !== API_MAJOR) throw new CborError("unsupported media version");
  const id = body2.bytes(1, 16, 16);
  body2.done();
  return id;
}
__name(decodeTurnRequest, "decodeTurnRequest");
var encodeTurnLease = /* @__PURE__ */ __name((lease) => encode(map([
  [0, API_MAJOR],
  [1, [...lease.urls]],
  [2, lease.username],
  [3, lease.credential],
  [4, lease.expires_at]
])), "encodeTurnLease");

// ../../packages/om-home-wire/src/media-sfu.ts
var MEDIA_SFU_FEATURE = "om.media.sfu.v1";
var MEDIA_SFU_PATHS = {
  rooms: "/v1/media/sfu/rooms",
  revoke: "/v1/media/sfu/rooms/revoke",
  add: "/v1/media/sfu/rooms/add",
  renew: "/v1/media/sfu/rooms/renew",
  delete: "/v1/media/sfu/rooms/delete",
  session: "/v1/media/sfu/session",
  tracks: "/v1/media/sfu/tracks",
  pull: "/v1/media/sfu/pull",
  renegotiate: "/v1/media/sfu/renegotiate",
  close: "/v1/media/sfu/close"
};
var MEDIA_SFU_ROOM_HEADER = "om-sfu-room";
var MEDIA_SFU_MAX_SEATS = 64;
var MEDIA_SFU_MAX_ROOM_SECONDS = 12 * 3600;
var MEDIA_SFU_MAX_SDP_BYTES = 16384;
var utf83 = new TextEncoder();
var bad = /* @__PURE__ */ __name((why) => {
  throw new CborError(why);
}, "bad");
var hex = /* @__PURE__ */ __name((b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""), "hex");
function open3(bytes) {
  const body2 = new Obj(decode(bytes));
  if (body2.uint(0) !== API_MAJOR) bad("unsupported media version");
  return body2;
}
__name(open3, "open");
function list(v, min, max, what) {
  if (!Array.isArray(v) || v.length < min || v.length > max) bad(`${what}: expected ${String(min)}..${String(max)} items`);
  return v;
}
__name(list, "list");
function uintIn(v, min, max, what) {
  if (typeof v !== "number" || v < min || v > max) bad(`${what}: expected ${String(min)}..${String(max)}`);
  return v;
}
__name(uintIn, "uintIn");
function sdp(v) {
  const n = utf83.encode(v).length;
  if (n < 1 || n > MEDIA_SFU_MAX_SDP_BYTES) bad("sdp: bad size");
  return v;
}
__name(sdp, "sdp");
function mid(v) {
  if (typeof v !== "string" || !/^[!-~]{1,16}$/.test(v)) bad("mid: expected 1..16 visible ASCII characters");
  return v;
}
__name(mid, "mid");
var kind = /* @__PURE__ */ __name((v) => uintIn(v, 1, 2, "kind"), "kind");
var capability = /* @__PURE__ */ __name((v) => v instanceof Uint8Array && v.length === 32 ? v : bad("capability: expected 32 bytes"), "capability");
function trackId(v) {
  const t = new Obj(v ?? null);
  const index = uintIn(t.uint(0), 0, 63, "index");
  const serial = uintIn(t.uint(1), 0, 65535, "serial");
  t.done();
  return { index, serial };
}
__name(trackId, "trackId");
var trackKey = /* @__PURE__ */ __name((t) => t.index * 65536 + t.serial, "trackKey");
var trackCbor = /* @__PURE__ */ __name((t) => map([[0, t.index], [1, t.serial]]), "trackCbor");
function unique(items, key, what) {
  if (new Set(items.map(key)).size !== items.length) bad(`${what}: repeated`);
}
__name(unique, "unique");
function expiry(at, nowSeconds2) {
  if (!Number.isSafeInteger(at) || at <= nowSeconds2 || at > nowSeconds2 + MEDIA_SFU_MAX_ROOM_SECONDS) bad("expires_at out of range");
  return at;
}
__name(expiry, "expiry");
function capList(v, min, max) {
  const caps = list(v, min, max, "capabilities").map(capability);
  unique(caps, hex, "capability");
  return caps;
}
__name(capList, "capList");
var enc2 = /* @__PURE__ */ __name((pairs) => encode(map([[0, API_MAJOR], ...pairs])), "enc");
var check = /* @__PURE__ */ __name((decoder, bytes) => {
  decoder(bytes);
  return bytes;
}, "check");
function decodeSfuRoomRequest(bytes) {
  const b = open3(bytes);
  const r = { id: b.bytes(1, 16, 16), seats: uintIn(b.raw(2), 2, MEDIA_SFU_MAX_SEATS, "seats") };
  b.done();
  return r;
}
__name(decodeSfuRoomRequest, "decodeSfuRoomRequest");
function decodeSfuRoom(bytes, nowSeconds2) {
  const b = open3(bytes);
  const r = { roomId: b.bytes(1, 16, 16), capabilities: capList(b.raw(2), 2, MEDIA_SFU_MAX_SEATS), expiresAt: expiry(b.uint(3), nowSeconds2) };
  b.done();
  return r;
}
__name(decodeSfuRoom, "decodeSfuRoom");
var encodeSfuRoom = /* @__PURE__ */ __name((r, nowSeconds2) => check((x) => decodeSfuRoom(x, nowSeconds2), enc2([[1, r.roomId], [2, [...r.capabilities]], [3, r.expiresAt]])), "encodeSfuRoom");
function decodeSfuRevoke(bytes) {
  const b = open3(bytes);
  const roomId = b.bytes(1, 16, 16);
  const indexes = list(b.raw(2), 1, MEDIA_SFU_MAX_SEATS, "indexes").map((x) => uintIn(x, 0, 63, "index"));
  b.done();
  for (let i = 1; i < indexes.length; i++) if ((indexes[i] ?? 0) <= (indexes[i - 1] ?? 0)) bad("indexes: not ascending");
  return { roomId, indexes };
}
__name(decodeSfuRevoke, "decodeSfuRevoke");
function decodeSfuAdd(bytes) {
  const b = open3(bytes);
  const r = { roomId: b.bytes(1, 16, 16), count: uintIn(b.raw(2), 1, MEDIA_SFU_MAX_SEATS - 2, "count") };
  b.done();
  return r;
}
__name(decodeSfuAdd, "decodeSfuAdd");
function decodeSfuAdded(bytes) {
  const b = open3(bytes);
  const firstIndex = uintIn(b.raw(1), 0, 63, "first index");
  const capabilities = capList(b.raw(2), 1, MEDIA_SFU_MAX_SEATS - 2);
  b.done();
  if (firstIndex < 1 || firstIndex + capabilities.length > MEDIA_SFU_MAX_SEATS) bad("added seats out of range");
  return { firstIndex, capabilities };
}
__name(decodeSfuAdded, "decodeSfuAdded");
var encodeSfuAdded = /* @__PURE__ */ __name((r) => check(decodeSfuAdded, enc2([[1, r.firstIndex], [2, [...r.capabilities]]])), "encodeSfuAdded");
function decodeSfuRoomRef(bytes) {
  const b = open3(bytes);
  const roomId = b.bytes(1, 16, 16);
  b.done();
  return roomId;
}
__name(decodeSfuRoomRef, "decodeSfuRoomRef");
function decodeSfuExpiry(bytes, nowSeconds2) {
  const b = open3(bytes);
  const at = expiry(b.uint(1), nowSeconds2);
  b.done();
  return at;
}
__name(decodeSfuExpiry, "decodeSfuExpiry");
var encodeSfuExpiry = /* @__PURE__ */ __name((at, nowSeconds2) => check((x) => decodeSfuExpiry(x, nowSeconds2), enc2([[1, at]])), "encodeSfuExpiry");
function decodeSfuSession(bytes) {
  const b = open3(bytes);
  const offer = sdp(b.text(1, 1, MEDIA_SFU_MAX_SDP_BYTES));
  const publish = list(b.raw(2), 0, 8, "publish").map((x) => {
    const p = new Obj(x);
    const r = { mid: mid(p.raw(0)), kind: kind(p.raw(1)) };
    p.done();
    return r;
  });
  b.done();
  unique(publish, (p) => p.mid, "mid");
  return { offer, publish };
}
__name(decodeSfuSession, "decodeSfuSession");
function decodeSfuSessionReply(bytes) {
  const b = open3(bytes);
  const answer = sdp(b.text(1, 1, MEDIA_SFU_MAX_SDP_BYTES));
  const published = list(b.raw(2), 0, 8, "published").map((x) => {
    const p = new Obj(x);
    const r = { mid: mid(p.raw(0)), track: trackId(p.raw(1)) };
    p.done();
    return r;
  });
  b.done();
  unique(published, (p) => p.mid, "mid");
  unique(published, (p) => trackKey(p.track), "track");
  if (published.some((p) => p.track.index !== published[0]?.track.index)) bad("published tracks of more than one index");
  return { answer, published };
}
__name(decodeSfuSessionReply, "decodeSfuSessionReply");
var encodeSfuSessionReply = /* @__PURE__ */ __name((r) => check(decodeSfuSessionReply, enc2([[1, r.answer], [2, r.published.map((p) => map([[0, p.mid], [1, trackCbor(p.track)]]))]])), "encodeSfuSessionReply");
function decodeSfuTracks(bytes) {
  const b = open3(bytes);
  const tracks = list(b.raw(1), 0, 512, "tracks").map((x) => {
    const t = new Obj(x);
    const r = { track: trackId(t.raw(0)), kind: kind(t.raw(1)) };
    t.done();
    return r;
  });
  b.done();
  unique(tracks, (t) => trackKey(t.track), "track");
  return tracks;
}
__name(decodeSfuTracks, "decodeSfuTracks");
var encodeSfuTracks = /* @__PURE__ */ __name((tracks) => check(decodeSfuTracks, enc2([[1, tracks.map((t) => map([[0, trackCbor(t.track)], [1, t.kind]]))]])), "encodeSfuTracks");
function decodeSfuPull(bytes) {
  const b = open3(bytes);
  const items = list(b.raw(1), 1, 16, "pull").map((x) => {
    const p = new Obj(x);
    const track = trackId(p.raw(0));
    const layer = p.has(1) ? uintIn(p.raw(1), 1, 2, "layer") : void 0;
    p.done();
    return layer === void 0 ? { track } : { track, layer };
  });
  b.done();
  unique(items, (p) => trackKey(p.track), "track");
  return items;
}
__name(decodeSfuPull, "decodeSfuPull");
function pullMatchesKind(item, kindOfTrack) {
  return kindOfTrack === 2 ? item.layer !== void 0 : item.layer === void 0;
}
__name(pullMatchesKind, "pullMatchesKind");
function decodeSfuPullReply(bytes) {
  const b = open3(bytes);
  const pulled = list(b.raw(1), 1, 16, "pulled").map((x) => {
    const p = new Obj(x);
    const r = { track: trackId(p.raw(0)), mid: mid(p.raw(1)) };
    p.done();
    return r;
  });
  const offer = b.has(2) ? sdp(b.text(2, 1, MEDIA_SFU_MAX_SDP_BYTES)) : void 0;
  b.done();
  unique(pulled, (p) => p.mid, "mid");
  unique(pulled, (p) => trackKey(p.track), "track");
  return offer === void 0 ? { pulled } : { pulled, offer };
}
__name(decodeSfuPullReply, "decodeSfuPullReply");
var encodeSfuPullReply = /* @__PURE__ */ __name((r) => check(decodeSfuPullReply, enc2([[1, r.pulled.map((p) => map([[0, trackCbor(p.track)], [1, p.mid]]))], [2, r.offer]])), "encodeSfuPullReply");
function decodeSfuRenegotiate(bytes) {
  const b = open3(bytes);
  const answer = sdp(b.text(1, 1, MEDIA_SFU_MAX_SDP_BYTES));
  b.done();
  return answer;
}
__name(decodeSfuRenegotiate, "decodeSfuRenegotiate");
function decodeSfuClose(bytes) {
  const b = open3(bytes);
  const mids2 = list(b.raw(1), 1, 16, "mids").map(mid);
  b.done();
  unique(mids2, (m) => m, "mid");
  return mids2;
}
__name(decodeSfuClose, "decodeSfuClose");
function decodeSfuOk(bytes) {
  open3(bytes).done();
}
__name(decodeSfuOk, "decodeSfuOk");
var encodeSfuOk = /* @__PURE__ */ __name(() => check(decodeSfuOk, enc2([])), "encodeSfuOk");

// ../../packages/om-home-wire/src/publication.ts
var PUBLICATION_FEATURE = "om.publication.mirror.v1";
var PUBLICATIONS_PATH = "/v1/publications";
var PUBLICATION_PAGE_TYPE = "application/cbor-seq";
var PUBLICATION_CAP_BYTES = 32;
var PUBLICATION_PAGE_MAX_BYTES = 64 * 1024;
var PUBLICATION_PAGE_MAX_INDEX = 999999;
function segment(b) {
  if (b.length !== 32) throw new CborError("expected 32 bytes");
  return toBase64Url(b);
}
__name(segment, "segment");
var publicationPath = /* @__PURE__ */ __name((id) => `${PUBLICATIONS_PATH}/${segment(id)}`, "publicationPath");
function publicationPagePath(id, log, page2) {
  if (!Number.isSafeInteger(page2) || page2 < 0 || page2 > PUBLICATION_PAGE_MAX_INDEX) throw new CborError("page out of range");
  return `${publicationPath(id)}/${log === "control" ? log : segment(log)}/${String(page2)}`;
}
__name(publicationPagePath, "publicationPagePath");
function bytes32(s) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(s)) return void 0;
  const b = fromBase64Url(s);
  return b.length === 32 && toBase64Url(b) === s ? b : void 0;
}
__name(bytes32, "bytes32");
function parsePublicationPath(path) {
  const m = /^\/v1\/publications\/([^/]+)(?:\/([^/]+)(?:\/(0|[1-9]\d{0,5}))?)?$/.exec(path);
  const id = bytes32(m?.[1] ?? "");
  if (!m || !id) return void 0;
  const log = m[2];
  if (log === void 0) return { id };
  if (m[3] === void 0) return bytes32(log) !== void 0 ? { id, log } : void 0;
  return log === "control" || bytes32(log) !== void 0 ? { id, log, page: Number(m[3]) } : void 0;
}
__name(parsePublicationPath, "parsePublicationPath");
var FOLLOWER_SEALED_MAX_BYTES = 2048;
function parseFollowerPath(path) {
  const m = /^\/v1\/publications\/([^/]+)\/followers(?:\/([^/]+))?$/.exec(path);
  const id = bytes32(m?.[1] ?? "");
  if (!m || !id) return void 0;
  if (m[2] === void 0) return { id };
  const follower = bytes32(m[2]);
  return follower === void 0 ? void 0 : { id, follower };
}
__name(parseFollowerPath, "parseFollowerPath");

// ../../packages/om-home-wire/src/watch.ts
var WATCH_FEATURE = "om.relay.watch.v1";
var WATCH_PATH = "/v1/push/watch";
var WATCH_LIMITS = {
  /** Pages one registration may name. */
  perDevice: 48,
  /** Largest registration body, bytes. */
  maxBodyBytes: 16 * 1024
};
var HEX64 = /^[0-9a-f]{64}$/;
var ETAG = /^[A-Za-z0-9_-]{43}$/;
function parseWatch(v) {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return void 0;
  const o = v;
  const { base, publication: publication2, log, page: page2, etag, more } = o;
  if (typeof base !== "string" || base.length === 0 || base.length > 512 || typeof publication2 !== "string" || !HEX64.test(publication2)) return void 0;
  if (typeof log !== "string" || log !== "control" && !HEX64.test(log)) return void 0;
  if (typeof page2 !== "number" || !Number.isSafeInteger(page2) || page2 < 0 || page2 >= PUBLICATION_PAGE_MAX_INDEX) return void 0;
  if (etag !== void 0 && (typeof etag !== "string" || !ETAG.test(etag))) return void 0;
  if (more !== void 0 && typeof more !== "boolean") return void 0;
  return { base, publication: publication2, log, page: page2, ...etag === void 0 ? {} : { etag }, ...more === true ? { more } : {} };
}
__name(parseWatch, "parseWatch");
function parseWatchRequest(text2) {
  let v;
  try {
    v = JSON.parse(text2);
  } catch {
    return void 0;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return void 0;
  const { endpoint, watches } = v;
  if (typeof endpoint !== "string" || endpoint.length === 0 || !Array.isArray(watches) || watches.length > WATCH_LIMITS.perDevice) return void 0;
  const out = [];
  for (const w of watches) {
    const parsed = parseWatch(w);
    if (parsed === void 0) return void 0;
    out.push(parsed);
  }
  return { endpoint, watches: out };
}
__name(parseWatchRequest, "parseWatchRequest");
function checkWatchBase(base, loopback = false) {
  let u;
  try {
    u = new URL(base);
  } catch {
    return void 0;
  }
  if (u.username !== "" || u.password !== "" || u.search !== "" || u.hash !== "" || base.includes("#") || base.includes("?")) return void 0;
  const normal = `${u.origin}${u.pathname}`.replace(/\/+$/, "");
  const host = u.hostname.toLowerCase();
  if (loopback && u.protocol === "http:" && host === "127.0.0.1") return normal;
  if (u.protocol !== "https:" || u.port !== "" || !host.includes(".") || host.endsWith(".") || host.startsWith("[") || /^[0-9.]+$/.test(host)) return void 0;
  return /\.(localhost|local|internal|home\.arpa|invalid)$/.test(host) ? void 0 : normal;
}
__name(checkWatchBase, "checkWatchBase");

// ../../packages/om-home-wire/src/room.ts
var ROOM_FEATURE = "om.room.fanout.v1";
var ROOMS_PATH = "/v1/rooms";
var ROOM_ID_BYTES = 32;
var ROOM_CAP_BYTES = 32;
var ROOM_HANDLE_BYTES = 16;
var ROOM_ITEM_MAX_BYTES = 133e3;
var ROOM_REGISTER_MAX = 64;
var ROOM_PAGE_MAX_ITEMS = 256;
var ROOM_BELL_URI_MAX = 256;
var ROOM_BELL_CAP_MIN = 32;
var ROOM_BELL_CAP_MAX = 64;
var ROOM_PAGE_MAX_BYTES = 1024 * 1024;
var ROOM_PAGE_REPLY_MAX = ROOM_PAGE_MAX_BYTES + ROOM_ITEM_MAX_BYTES + 16 * ROOM_PAGE_MAX_ITEMS;
var ROOM_SUBPROTOCOL = "om-room.v1";
function parseRoomPath(path) {
  const m = /^\/v1\/rooms\/([A-Za-z0-9_-]{43})(\/devices|\/devices\/revoke|\/registration|\/items|\/items\/after\/(0|[1-9]\d{0,14})|\/wake|\/doorbell)?$/.exec(path);
  if (!m || m[1] === void 0) return void 0;
  const id = fromBase64Url(m[1]);
  if (id.length !== ROOM_ID_BYTES || toBase64Url(id) !== m[1]) return void 0;
  if (m[3] !== void 0) return { id, op: "read", after: Number(m[3]) };
  const op = m[2] === void 0 ? "room" : m[2] === "/devices/revoke" ? "revoke" : m[2].slice(1);
  return { id, op };
}
__name(parseRoomPath, "parseRoomPath");
var head2 = /* @__PURE__ */ __name((v) => {
  const o = new Obj(decode(v));
  if (o.uint(0) !== 1) throw new CborError("unsupported version");
  return o;
}, "head");
function decodeRoomRegister(b) {
  const o = head2(b);
  const list2 = o.mapList(2, ROOM_REGISTER_MAX);
  o.done();
  if (list2.length === 0) throw new CborError("no devices");
  return list2.map((d) => {
    const out = { handle: d.bytes(0, ROOM_HANDLE_BYTES, ROOM_HANDLE_BYTES), read: d.bytes(1, ROOM_CAP_BYTES, ROOM_CAP_BYTES), write: d.bytes(2, ROOM_CAP_BYTES, ROOM_CAP_BYTES) };
    d.done();
    return out;
  });
}
__name(decodeRoomRegister, "decodeRoomRegister");
function decodeRoomRevoke(b) {
  const o = head2(b);
  const handles = o.byteList(2, 1, ROOM_REGISTER_MAX, ROOM_HANDLE_BYTES, ROOM_HANDLE_BYTES);
  o.done();
  return handles;
}
__name(decodeRoomRevoke, "decodeRoomRevoke");
function decodeRoomRotate(b) {
  const o = head2(b);
  const next = o.bytes(2, ROOM_CAP_BYTES, ROOM_CAP_BYTES);
  o.done();
  return next;
}
__name(decodeRoomRotate, "decodeRoomRotate");
var bellChecked = /* @__PURE__ */ __name((b) => {
  if (b.relayUri.length < 1 || b.relayUri.length > ROOM_BELL_URI_MAX || b.cap.length < ROOM_BELL_CAP_MIN || b.cap.length > ROOM_BELL_CAP_MAX) throw new CborError("bad doorbell route");
  return b;
}, "bellChecked");
function decodeRoomBell(bytes) {
  const o = head2(bytes);
  const out = { relayUri: o.text(2, 1, ROOM_BELL_URI_MAX), cap: o.bytes(3, ROOM_BELL_CAP_MIN, ROOM_BELL_CAP_MAX) };
  o.done();
  return bellChecked(out);
}
__name(decodeRoomBell, "decodeRoomBell");
var encodeRoomReceipt = /* @__PURE__ */ __name((seq) => encode(map([[0, 1], [1, seq]])), "encodeRoomReceipt");
function encodeRoomPage(page2) {
  return encode(map([[0, 1], [1, page2.items.map((i) => [i.seq, i.bytes])], [2, page2.more], [3, page2.head], [4, page2.floor]]));
}
__name(encodeRoomPage, "encodeRoomPage");
function decodeRoomSocketAuth(b) {
  const o = head2(b);
  const read = o.bytes(1, ROOM_CAP_BYTES, ROOM_CAP_BYTES);
  o.done();
  return read;
}
__name(decodeRoomSocketAuth, "decodeRoomSocketAuth");
function encodeRoomSocketEvent(e) {
  return e.kind === "ready" ? encode(map([[0, 1], [1, 1], [2, e.head]])) : encode(map([[0, 1], [1, 2], [2, e.seq], [3, e.bytes]]));
}
__name(encodeRoomSocketEvent, "encodeRoomSocketEvent");

// ../../packages/om-home-wire/src/index.ts
var FEATURES = {
  relayQueues: "om.relay.queues.v1",
  relayWake: "om.relay.wake.v1",
  /** `POST /v1/relay/deposit-quiet`: stored like any deposit, never a push (ADR-0387). A sender need not read this: a Home without it answers `not_found`. */
  relayQuiet: "om.relay.quiet.v1",
  /** A queue's owner may let its depositors ask whether the owner's device is connected, or when it last was (ADR-0403); `POST /v1/relay/presence`. */
  relayPresence: "om.relay.presence.v1",
  /** A dedicated queue can be retired by its admin capability and is released after a tombstone horizon (ADR-0229 section 3). */
  relayQueueRetire: "om.relay.queue-retire.v1",
  /** The Home lets only its owner create resources (queues, descriptors, key pools, intro services); see `admissionHash`. */
  admission: "om.admission.v1",
  keysPool: "om.keys.pool.v1",
  keysAnonymousFetch: "om.keys.fetch-throttled.v1",
  /** Fetching a device's bundle needs a capability its owner granted for one relationship (D4). */
  keysRelationshipCaps: "om.keys.relationship-caps.v1",
  discoveryPut: "om.discovery.put.v1",
  discoveryDelete: "om.discovery.delete.v1",
  introGate: "om.intro.v1",
  /** A bounded encrypted blob spool (put, get, delete by capability); offered only where the Home has owner admission (docs/reports/2026-11-04-attachments-home-status.md). */
  blobSpool: "om.blob.spool.v1",
  /** Kept objects of the owner's storage pool in their own bucket (ADR-0419, ADR-0425; home-api.md section 11). Owner and device admissions only. */
  pool: "om.pool.v1",
  /** The usage read of the personal limits profile (admin capability; see usage.ts). */
  relayUsage: USAGE_FEATURE,
  /** The owner reads which signed release the Home runs (ADR-0358, home-api.md section 3.6); offered only where the Home has owner admission. */
  relayRelease: RELEASE_FEATURE,
  /** RecoveryRecord store, recovery inbox and veto board (ADR-0201); offered only where the Home has owner admission. */
  recoveryStore: RECOVERY_FEATURE,
  /** Optional push wake: an empty, signed push to a browser endpoint the owner registered, only when nobody is listening (ADR-0210). Offered only where the Home has owner admission. */
  relayPush: PUSH_FEATURE,
  /** Optional: a hosted guest may register push for its own mailboxes (ADR-0354 amendment 2026-12-31). Offered with push and guest passes. */
  relayPushGuest: PUSH_GUEST_FEATURE,
  /** Optional: the Home looks at channel pages elsewhere and wakes a device when one grows (ADR-0365 amendment). Offered with push. */
  relayWatch: WATCH_FEATURE,
  mediaTurn: MEDIA_FEATURE,
  /** Group-call forwarding through the owner's forwarder, by seat index only (ADR-0305); offered only with a forwarding backend, the usage meter and owner admission. */
  mediaSfu: MEDIA_SFU_FEATURE,
  /** Guest passes and hosted guests (ADR-0354, home-api.md section 3.4); offered only where the Home has owner admission and the guest registry. */
  sponsorship: "om.sponsorship.v1",
  /** Review and tester links: throwaway accounts from a link (ADR-0461, home-api.md section 12). Only on a Beacon kept for review. */
  reviewLinks: "om.review.links.v1",
  /** One person's linked devices share this Home, each with an admission of its own (ADR-0377, home-api.md section 3.7); offered only where the Home has owner admission and the registry. */
  deviceAdmissions: DEVICES_FEATURE,
  /** The pages of a channel's append-only logs (ADR-0365, home-api.md section 9); offered only where the Home has owner admission. */
  publicationMirror: PUBLICATION_FEATURE,
  /** One queue per group, written once and read by every device of the group (ADR-0332, ADR-0420, home-api.md section 10); offered only where the Home has owner admission. */
  roomFanout: ROOM_FEATURE
};

// package.json
var version = "0.7.0";

// src/media-owner.ts
function mediaOwnerHash(named, admission) {
  const owner = (named ?? "").trim().toLowerCase();
  if (owner !== "") return /^[0-9a-f]{64}$/.test(owner) ? owner : void 0;
  return admission.length === 1 ? admission[0] : void 0;
}
__name(mediaOwnerHash, "mediaOwnerHash");

// src/sfu.ts
import { DurableObject } from "cloudflare:workers";

// src/sfu-backend.ts
var ForwarderError = class extends Error {
  static {
    __name(this, "ForwarderError");
  }
};
var REPLY_MAX = 65536;
var text = /* @__PURE__ */ __name((v) => {
  if (typeof v !== "string" || v.length === 0 || v.length > REPLY_MAX) throw new ForwarderError("bad forwarder reply");
  return v;
}, "text");
function sdpOf(sd, type) {
  if (sd?.type !== type) throw new ForwarderError("bad forwarder reply");
  return text(sd.sdp);
}
__name(sdpOf, "sdpOf");
function mids(r, n) {
  const tracks = r.tracks;
  if (!Array.isArray(tracks) || tracks.length !== n) throw new ForwarderError("bad forwarder reply");
  return tracks.map((t) => {
    if (t.errorCode !== void 0) throw new ForwarderError("forwarder refused a track");
    return text(t.mid);
  });
}
__name(mids, "mids");
var CloudflareRealtime = class {
  constructor(base, appId, token, fetcher) {
    this.base = base;
    this.appId = appId;
    this.token = token;
    this.fetcher = fetcher;
    if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~-]+)*$/.test(base) || !/^[A-Za-z0-9_-]{1,128}$/.test(appId) || token.length === 0) {
      throw new ForwarderError("forwarder not configured");
    }
  }
  static {
    __name(this, "CloudflareRealtime");
  }
  async call(method, path, body2) {
    const response = await this.fetcher(new Request(`${this.base}/apps/${this.appId}/${path}`, {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(8e3),
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(body2)
    }));
    if (!response.ok) throw new ForwarderError(`forwarder status ${String(response.status)}`);
    const raw = await response.text();
    if (raw.length > REPLY_MAX) throw new ForwarderError("forwarder reply too large");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new ForwarderError("bad forwarder reply");
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new ForwarderError("bad forwarder reply");
    const r = parsed;
    if (r.errorCode !== void 0) throw new ForwarderError("forwarder refused");
    return r;
  }
  async open(offer, publish) {
    const sd = { type: "offer", sdp: offer };
    if (publish.length === 0) {
      const r2 = await this.call("POST", "sessions/new", { sessionDescription: sd });
      return { session: text(r2.sessionId), answer: sdpOf(r2.sessionDescription, "answer") };
    }
    const session = text((await this.call("POST", "sessions/new", {})).sessionId);
    const r = await this.call("POST", `sessions/${encodeURIComponent(session)}/tracks/new`, {
      sessionDescription: sd,
      tracks: publish.map((t) => ({ location: "local", mid: t.mid, trackName: t.name }))
    });
    mids(r, publish.length);
    return { session, answer: sdpOf(r.sessionDescription, "answer") };
  }
  async pull(session, tracks) {
    const r = await this.call("POST", `sessions/${encodeURIComponent(session)}/tracks/new`, {
      tracks: tracks.map((t) => ({
        location: "remote",
        sessionId: t.session,
        trackName: t.name,
        ...t.rid === void 0 ? {} : { simulcast: { preferredRid: t.rid, priorityOrdering: "none", ridNotAvailable: "asciibetical" } }
      }))
    });
    const got = mids(r, tracks.length);
    return r.requiresImmediateRenegotiation === true ? { mids: got, offer: sdpOf(r.sessionDescription, "offer") } : { mids: got };
  }
  async layer(session, mid2, rid) {
    const r = await this.call("PUT", `sessions/${encodeURIComponent(session)}/tracks/update`, {
      tracks: [{ mid: mid2, simulcast: { preferredRid: rid, priorityOrdering: "none", ridNotAvailable: "asciibetical" } }]
    });
    mids(r, 1);
  }
  async renegotiate(session, answer) {
    await this.call("PUT", `sessions/${encodeURIComponent(session)}/renegotiate`, { sessionDescription: { type: "answer", sdp: answer } });
  }
  async close(session, closing) {
    if (closing.length === 0) return;
    await this.call("PUT", `sessions/${encodeURIComponent(session)}/tracks/close`, { tracks: closing.map((mid2) => ({ mid: mid2 })), force: true });
  }
};

// src/limits.ts
var DAY = 86400;
var LIMITS = {
  /** Largest SealedDeliveryEnvelope: 131088-byte ciphertext, 1120-byte HPKE enc and a few dozen bytes of framing. */
  maxDepositBytes: 133e3,
  maxQueueItems: 512,
  maxQueueBytes: 16 * 1024 * 1024,
  /** Retention bound; a sealed wrapper's own authenticated expiry may be shorter, never longer (SEALED_SENDER_DELIVERY_PROFILE section 7). */
  maxRetentionSeconds: 14 * DAY,
  defaultRetentionSeconds: 7 * DAY,
  /** spec/registries/om-time-fields.json default skew. */
  skewSeconds: 300,
  /** Per deposit capability token bucket. */
  depositBurst: 30,
  depositRefillPerSecond: 1,
  /** Wake channel (feature om.relay.wake.v1): sockets one queue holds at once, authenticated or not. */
  maxWakeSockets: 8,
  drainPageItems: 64,
  drainPageBytes: 1024 * 1024,
  maxDepositCapabilities: 64,
  /** Rows of the replay set and of the request_id idempotency table kept per queue (oldest dropped first): a hostile but valid depositor cannot grow storage without bound. */
  maxReplayRows: 8192,
  maxCapabilityRows: 512,
  /** request_id idempotency horizon across restarts (home-api.md section 5). */
  idempotencySeconds: 7 * DAY,
  rotateOverlapSeconds: DAY,
  rotateResultSeconds: 600,
  /**
   * Blob spool (feature om.blob.spool.v1), deliberately small: a free-plan Home keeps no card and no R2, so the spool is a
   * temporary hand-over area for small attachments, not storage. 32 MiB holds a few photos for a week; one object is at most
   * 4 MiB so a put stays well inside a Worker's 128 MB and a Durable Object's request budget. Larger files travel directly
   * between the two devices or through a BlobStore the person enables (STORAGE_AND_BLOB_ARCHITECTURE). Operational values, never protocol constants.
   */
  maxBlobSpoolBytes: 32 * 1024 * 1024,
  maxBlobBytes: 4 * 1024 * 1024,
  maxBlobs: 64,
  /** Key pool. */
  maxOneTimePerKind: 100,
  maxBundleBytes: 65536,
  /** Relationship fetch capabilities one device pool holds (one per accepted relationship). */
  maxFetchCapabilities: 256,
  fetchBurst: 8,
  fetchRefillSeconds: 600,
  /** Descriptor store. */
  maxDescriptorBytes: 32768,
  maxDescriptorSeconds: 30 * DAY,
  descriptorReadBurst: 20,
  descriptorReadRefillSeconds: 5,
  /** Publication mirror (ADR-0365 decision 5): channels per Home, bytes per channel, and each channel's read bucket (all readers together). */
  maxPublications: 10,
  maxPublicationBytes: 64 * 1024 * 1024,
  publicationReadBurst: 600,
  publicationReadRefillPerSecond: 1,
  maxFollowers: 5e3,
  maxFollowerNames: 500,
  /** Group queues (ADR-0332, ADR-0420): queues per Home, devices registered in all of them (the free-plan budget of one 2,000-device group or about four of 512), and what one queue holds. */
  maxRooms: 10,
  maxRoomDevices: 2e3,
  maxRoomBytes: 32 * 1024 * 1024,
  maxRoomItems: 16384,
  /** Per read capability: about 60 reads a day with a burst of 10. A device with its socket open is pushed new items and reads only to catch up. */
  roomReadBurst: 10,
  roomReadRefillSeconds: 1440,
  maxRoomWaitingSockets: 64,
  /** Doorbells (ADR-0332 rule 6): at most one an hour and eight a day per device, rung a moment after the write, in batches that fit one alarm run. */
  roomBellSeconds: 3600,
  roomBellsPerDay: 8,
  roomBellDelaySeconds: 2,
  roomBellBatch: 40,
  /** A queue nobody wrote to or read for this long is removed with its devices. */
  roomIdleDays: 400,
  /** IntroGate. */
  maxTicketsPerService: 256,
  maxTicketUses: 16,
  maxTicketSeconds: 14 * DAY,
  maxTicketPayload: 65536,
  maxPendingRequests: 256,
  submitBurst: 20,
  submitRefillPerSecond: 2,
  /**
   * RecoveryStore (feature om.recovery.store.v1, ADR-0201, home-api.md section 8.4). Starting points scaled from the numbers above,
   * not measurements: one record per recovery lineage (a few at most), a put pace of the fetch refill, an inbox that holds a handful of
   * signed objects. Operational values, never protocol constants; advertised in ProviderCapabilities.limits.
   */
  maxRecoveryRecordBytes: 1048576,
  maxRecoveryRecords: 16,
  maxRecoveryInboxes: 16,
  recoveryPutBurst: 6,
  recoveryPutRefillSeconds: 600,
  recoveryGetBurst: 10,
  recoveryGetRefillSeconds: 30,
  /** Failed gets (wrong capability or unknown locator), whole Home: bounds guessing without per-locator state for locators that do not exist. */
  recoveryFailedGetBurst: 30,
  recoveryFailedGetRefillSeconds: 10,
  /** Per inbox. */
  recoveryRequestsPerDay: 3,
  recoveryPendingRequests: 8,
  recoveryPendingVetoes: 32,
  recoveryPendingVetoesPerDigest: 16,
  recoveryControllerVetoesPerDigest: 8,
  /** Separate rolling-hour admission budgets per inbox for public and controller-capability vetoes. */
  recoveryVetoesPerHour: 8,
  recoveryControllerVetoesPerHour: 8,
  /** Fan-out and veto posts, whole Home (the only recovery limits that answer `rate_limited` to a poster). */
  recoveryPostBurst: 10,
  recoveryPostRefillSeconds: 60,
  recoveryDrainBurst: 20,
  recoveryDrainRefillSeconds: 5,
  recoveryVetoReadBurst: 10,
  recoveryVetoReadRefillSeconds: 30,
  /** A signed RecoveryRequest or RecoveryVeto (the registry maximum of object types 4 and 5). */
  maxRecoveryObjectBytes: 16384,
  recoveryRecordRetentionSeconds: 400 * DAY,
  recoveryInboxRetentionSeconds: 400 * DAY
};
var PERSONAL_LIMITS = {
  maxQueueItems: 128,
  maxQueueBytes: 8 * 1024 * 1024,
  maxDepositCapabilities: 16,
  maxBlobSpoolBytes: 16 * 1024 * 1024,
  maxBlobs: 32,
  maxRecoveryRecords: 4,
  maxRecoveryInboxes: 4
};
var STORE_BLOB_LIMITS = {
  maxBlobSpoolBytes: 2 * 1024 * 1024 * 1024,
  maxBlobBytes: 16 * 1024 * 1024,
  maxBlobs: 4096
};
var POOL_LIMITS = {
  maxPoolBytes: 7 * 1024 * 1024 * 1024,
  maxObjectBytes: 16 * 1024 * 1024,
  maxObjects: 2e4
};
var GUEST_LIMITS = {
  /** Hosted guests at once, and new passes redeemed per UTC day (operator, 2026-12-21). Past either, an invite still works: the person goes to normal setup. */
  maxGuests: 10,
  passesPerDay: 5,
  /** Passes minted and not yet redeemed, so a runaway client cannot grow the registry. */
  maxOpenPasses: 32,
  /** A place from a group link nobody has approved stops counting, and can make nothing new, after this long (ADR-0453). */
  unapprovedSeconds: DAY,
  maxPassSeconds: 14 * DAY,
  /** A grant lasts 30 days from redemption and is not renewable (finishing setup replaces it). */
  grantSeconds: 30 * DAY,
  /** Resources one guest may create in all: queues, key pools, descriptors, introduction services. */
  resources: 12,
  /** Push registrations one guest may hold in all (a mailbox and a browser each), apart from the owner's own (ADR-0354 amendment 2026-12-31). */
  pushSubscriptions: 12,
  maxQueueItems: 64,
  maxQueueBytes: 1024 * 1024,
  /** The ordinary single-deposit size: a first-contact reply carries key material and is larger than a padded chat message (found by the guest-journey e2e: a 20 000 byte cap refused the owner's acceptance). The 1 MiB queue cap and the blob spool (owners only) keep a guest small. */
  maxDepositBytes: 133e3,
  maxDepositCapabilities: 8,
  retentionSeconds: 7 * DAY,
  /**
   * R-266 (PC-D06): once a guest is removed, leaves, or the grant ends, its queues keep taking deposits and serving drains for this long,
   * announce the end through the mailbox, and then close (a deposit is answered `revoked`, the ordinary closed answer).
   */
  closureFloorSeconds: 30 * DAY
};
var MAILBOX_CLOSES_HEADER = "OM-Mailbox-Closes-At";
var USAGE_CONFIG = {
  workerRequestsPerDay: 1e5,
  durableObjectRequestsPerDay: 1e5,
  /** SQLite-backed Durable Objects, Workers Free, read 2026-12-22: 100,000 rows written a day and 5 GB stored in all. */
  rowsWrittenPerDay: 1e5,
  storedBytes: 5e9,
  softRatio: 0.8,
  uploadRatio: 0.9,
  hardRatio: 0.97
};
var profileOf = /* @__PURE__ */ __name((env) => {
  const p = (env.OM_PROFILE ?? "").trim().toLowerCase();
  return p === "" || p === "default" ? "default" : "personal";
}, "profileOf");
var hasOwner = /* @__PURE__ */ __name((raw) => (raw ?? "").split(",").some((h) => /^[0-9a-f]{64}$/.test(h.trim().toLowerCase())), "hasOwner");
var usageOn = /* @__PURE__ */ __name((env) => env.USAGE !== void 0 && env.OM_USAGE !== "0" && (profileOf(env) === "personal" || hasOwner(env.OM_ADMISSION)), "usageOn");
var blobLimitsOf = /* @__PURE__ */ __name((env) => env.OM_STORE === void 0 ? { maxBlobBytes: LIMITS.maxBlobBytes, maxBlobSpoolBytes: limitsOf(env).maxBlobSpoolBytes, maxBlobs: limitsOf(env).maxBlobs } : STORE_BLOB_LIMITS, "blobLimitsOf");
var limitsOf = /* @__PURE__ */ __name((env) => profileOf(env) === "personal" ? { ...LIMITS, ...PERSONAL_LIMITS } : LIMITS, "limitsOf");
var TESTER_LIMITS = {
  accountDays: 7,
  /** A link's default life; the owner may choose another, or none (the store review link). */
  linkDays: 14,
  defaultLiveAccounts: 20,
  maxLiveAccounts: 100,
  maxLinks: 16,
  /** Queues, key pools, descriptors and introduction services one tester account may make. */
  resources: 24,
  labelChars: 40
};

// src/sql.ts
var ROWS_BATCH_DEFAULT = 64;
var SIZE_STEP_BYTES = 64 * 1024;
function metered(ctx, env) {
  const raw = ctx.storage.sql;
  const usage2 = env.USAGE;
  if (usage2 === void 0 || !usageOn(env)) return { sql: raw, setAlarm: /* @__PURE__ */ __name((at) => ctx.storage.setAlarm(at), "setAlarm"), emptied: /* @__PURE__ */ __name(() => Promise.resolve(), "emptied") };
  const n = Number(env.OM_USAGE_ROWS_BATCH);
  const batch = Number.isSafeInteger(n) && n >= 1 ? n : ROWS_BATCH_DEFAULT;
  let pending = 0;
  let reported = 0;
  let queued = false;
  let key;
  const report = /* @__PURE__ */ __name(async (size) => {
    const rows = pending;
    pending = 0;
    queued = false;
    const before = reported;
    reported = size;
    try {
      key ??= Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ctx.id.toString()))).slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
      await usage2.get(usage2.idFromName("meter")).noteStorage(key, rows, size);
    } catch {
      pending += rows;
      reported = before;
    }
  }, "report");
  const note = /* @__PURE__ */ __name((rows) => {
    if (rows <= 0) return;
    pending += rows;
    if (queued || pending < batch && Math.abs(raw.databaseSize - reported) < SIZE_STEP_BYTES) return;
    queued = true;
    ctx.waitUntil(Promise.resolve().then(() => report(raw.databaseSize)));
  }, "note");
  const sql = {
    exec: /* @__PURE__ */ __name((query, ...binds) => {
      const cursor = raw.exec(query, ...binds);
      note(cursor.rowsWritten);
      return cursor;
    }, "exec"),
    get databaseSize() {
      return raw.databaseSize;
    }
  };
  return {
    sql,
    setAlarm: /* @__PURE__ */ __name(async (at) => {
      await ctx.storage.setAlarm(at);
      note(1);
    }, "setAlarm"),
    emptied: /* @__PURE__ */ __name(() => report(0), "emptied")
  };
}
__name(metered, "metered");
function all(sql, query, ...binds) {
  return sql.exec(query, ...binds).toArray();
}
__name(all, "all");
function one(sql, query, ...binds) {
  return all(sql, query, ...binds)[0];
}
__name(one, "one");
function run(sql, query, ...binds) {
  sql.exec(query, ...binds);
}
__name(run, "run");
function getMeta(sql, key) {
  return one(sql, "SELECT v FROM meta WHERE k = ?", key)?.v;
}
__name(getMeta, "getMeta");
function setMeta(sql, key, value) {
  run(sql, "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", key, value);
}
__name(setMeta, "setMeta");
function metaNumber(sql, key, fallback = 0) {
  const v = getMeta(sql, key);
  return typeof v === "number" ? v : fallback;
}
__name(metaNumber, "metaNumber");
function metaString(sql, key) {
  const v = getMeta(sql, key);
  return typeof v === "string" ? v : void 0;
}
__name(metaString, "metaString");

// src/util.ts
var nowSeconds = /* @__PURE__ */ __name(() => Math.floor(Date.now() / 1e3), "nowSeconds");
function randomBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}
__name(randomBytes, "randomBytes");
async function capHash(cap) {
  return toHex(await sha256(cap));
}
__name(capHash, "capHash");
async function fingerprint(...parts) {
  return toHex(await sha256(...parts));
}
__name(fingerprint, "fingerprint");
async function reply(fn) {
  try {
    return { ok: true, body: await fn() };
  } catch (e) {
    if (e instanceof HomeError) {
      return {
        ok: false,
        error: e.errorName,
        ...e.options.retryAfterSeconds === void 0 ? {} : { retryAfterSeconds: e.options.retryAfterSeconds },
        ...e.options.detail === void 0 ? {} : { detail: e.options.detail }
      };
    }
    throw e;
  }
}
__name(reply, "reply");
function errorResponse(name, opts = {}) {
  return encodeHomeError(new HomeError(name, opts));
}
__name(errorResponse, "errorResponse");
function takeToken(tokens, at, now, burst, refillPerSecond) {
  const t = Math.min(burst, tokens + Math.max(0, now - at) * refillPerSecond);
  if (t >= 1) return { allowed: true, tokens: t - 1, waitSeconds: 0 };
  return { allowed: false, tokens: t, waitSeconds: Math.max(1, Math.ceil((1 - t) / refillPerSecond)) };
}
__name(takeToken, "takeToken");
var MAX_SAFE = Number.MAX_SAFE_INTEGER;

// src/sfu.ts
var SFU_STALE_SECONDS = 45;
var TICK_SECONDS = 15;
var MINUTE = 60;
var SFU_BYTES_PER_MINUTE = { audio: 3e5, low: 525e4, high: 135e5 };
var bytesPerMinute = /* @__PURE__ */ __name((kind2, layer) => kind2 === 1 ? SFU_BYTES_PER_MINUTE.audio : layer === 2 ? SFU_BYTES_PER_MINUTE.high : SFU_BYTES_PER_MINUTE.low, "bytesPerMinute");
var ridOf = /* @__PURE__ */ __name((layer) => layer === void 0 ? void 0 : layer === 2 ? "h" : "l", "ridOf");
var trackName = /* @__PURE__ */ __name((index, serial) => `${String(index)}-${String(serial)}`, "trackName");
var month = /* @__PURE__ */ __name((now) => {
  const d = new Date(now * 1e3);
  return d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
}, "month");
function forwarderOf(env) {
  const base = env.OM_REALTIME_API_BASE?.trim(), id = env.OM_REALTIME_APP_ID?.trim(), token = env.OM_REALTIME_APP_TOKEN?.trim();
  if (!base || !id || !token) return void 0;
  const api = env.REALTIME_API;
  try {
    return new CloudflareRealtime(base, id, token, api === void 0 ? (r) => fetch(r) : (r) => api.fetch(r));
  } catch {
    return void 0;
  }
}
__name(forwarderOf, "forwarderOf");
function mediaBudgetBytes(env) {
  const n = Number(env.OM_MEDIA_BUDGET_GB ?? "");
  return Math.floor((Number.isFinite(n) && n > 0 && n <= 1e6 ? n : 900) * 1e9);
}
__name(mediaBudgetBytes, "mediaBudgetBytes");
var fail = /* @__PURE__ */ __name((name, detail) => {
  throw new HomeError(name, detail === void 0 ? {} : { detail });
}, "fail");
var SfuRoom = class extends DurableObject {
  static {
    __name(this, "SfuRoom");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.init();
  }
  init() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS seats (idx INTEGER PRIMARY KEY, cap TEXT NOT NULL UNIQUE, revoked INTEGER NOT NULL DEFAULT 0)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sessions (idx INTEGER PRIMARY KEY, session TEXT NOT NULL, seen INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS tracks (idx INTEGER NOT NULL, serial INTEGER NOT NULL, kind INTEGER NOT NULL, mid TEXT NOT NULL, PRIMARY KEY (idx, serial))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pulls (idx INTEGER NOT NULL, mid TEXT NOT NULL, t_idx INTEGER NOT NULL, t_serial INTEGER NOT NULL, layer INTEGER NOT NULL, paid_until INTEGER NOT NULL, PRIMARY KEY (idx, mid))");
  }
  forwarder() {
    return forwarderOf(this.env) ?? fail("not_found");
  }
  expiresAt() {
    return metaNumber(this.sql, "expires_at");
  }
  live() {
    const at = this.expiresAt();
    if (at === 0) fail("unauthorized");
    if (at <= nowSeconds()) fail("expired");
  }
  async newSeats(from, count2) {
    const caps = [];
    for (let i = 0; i < count2; i++) {
      const cap = randomBytes(32);
      run(this.sql, "INSERT INTO seats (idx, cap) VALUES (?, ?)", from + i, await capHash(cap));
      caps.push(cap);
    }
    return caps;
  }
  async schedule() {
    const busy = one(this.sql, "SELECT count(*) AS n FROM sessions")?.n ?? 0;
    const at = busy > 0 ? nowSeconds() + TICK_SECONDS : this.expiresAt();
    if (at > 0) await this.store.setAlarm(at * 1e3);
  }
  // ---- owner ----
  /** Makes the room. A second request for the same room (the same idempotency identity) is `spent_token`: capabilities are shown once. */
  async create(roomId, seats) {
    return reply(async () => {
      if (getMeta(this.sql, "expires_at") !== void 0 || getMeta(this.sql, "ended") !== void 0) fail("spent_token");
      const expiresAt = nowSeconds() + MEDIA_SFU_MAX_ROOM_SECONDS;
      setMeta(this.sql, "expires_at", expiresAt);
      setMeta(this.sql, "serial", 0);
      const capabilities = await this.newSeats(0, seats);
      await this.schedule();
      return encodeSfuRoom({ roomId, capabilities, expiresAt }, nowSeconds());
    });
  }
  async revoke(indexes) {
    return reply(async () => {
      this.live();
      for (const idx of indexes) {
        run(this.sql, "UPDATE seats SET revoked = 1 WHERE idx = ?", idx);
        await this.dropSeat(idx);
      }
      await this.schedule();
      return encodeSfuOk();
    });
  }
  async add(count2) {
    return reply(async () => {
      this.live();
      const next = (one(this.sql, "SELECT max(idx) AS m FROM seats")?.m ?? -1) + 1;
      if (next + count2 > MEDIA_SFU_MAX_SEATS) fail("quota", quotaDetail(1, false));
      return encodeSfuAdded({ firstIndex: next, capabilities: await this.newSeats(next, count2) });
    });
  }
  async renew() {
    return reply(async () => {
      this.live();
      const expiresAt = nowSeconds() + MEDIA_SFU_MAX_ROOM_SECONDS;
      setMeta(this.sql, "expires_at", expiresAt);
      await this.schedule();
      return encodeSfuExpiry(expiresAt, nowSeconds());
    });
  }
  async remove() {
    return reply(async () => {
      this.live();
      await this.end();
      return encodeSfuOk();
    });
  }
  // ---- participants ----
  /** The seat a capability holds, or `unauthorized` (also for a revoked seat or another room's capability). */
  async seat(cap) {
    this.live();
    const row = one(this.sql, "SELECT idx FROM seats WHERE cap = ? AND revoked = 0", await capHash(cap));
    return row?.idx ?? fail("unauthorized");
  }
  sessionOf(idx) {
    return one(this.sql, "SELECT session FROM sessions WHERE idx = ?", idx)?.session ?? fail("invalid_request");
  }
  seen(idx) {
    run(this.sql, "UPDATE sessions SET seen = ? WHERE idx = ?", nowSeconds(), idx);
  }
  async session(cap, req) {
    return reply(async () => {
      const idx = await this.seat(cap);
      const forwarder = this.forwarder();
      await this.dropSeat(idx);
      const first = metaNumber(this.sql, "serial");
      if (first + req.publish.length > 65535) fail("quota", quotaDetail(1, false));
      const names = req.publish.map((p, i) => ({ mid: p.mid, name: trackName(idx, first + i) }));
      let opened;
      try {
        opened = await forwarder.open(req.offer, names);
      } catch (e) {
        return this.forwarderFailed(e);
      }
      setMeta(this.sql, "serial", first + req.publish.length);
      run(this.sql, "INSERT INTO sessions (idx, session, seen) VALUES (?, ?, ?)", idx, opened.session, nowSeconds());
      req.publish.forEach((p, i) => {
        run(this.sql, "INSERT INTO tracks (idx, serial, kind, mid) VALUES (?, ?, ?, ?)", idx, first + i, p.kind, p.mid);
      });
      await this.schedule();
      return encodeSfuSessionReply({
        answer: opened.answer,
        published: req.publish.map((p, i) => ({ mid: p.mid, track: { index: idx, serial: first + i } }))
      });
    });
  }
  async tracks(cap) {
    return reply(async () => {
      const idx = await this.seat(cap);
      this.seen(idx);
      const rows = all(this.sql, "SELECT idx, serial, kind FROM tracks ORDER BY idx, serial");
      return encodeSfuTracks(rows.map((r) => ({ track: { index: r.idx, serial: r.serial }, kind: r.kind })));
    });
  }
  async pull(cap, items) {
    return reply(async () => {
      const idx = await this.seat(cap);
      const session = this.sessionOf(idx);
      this.seen(idx);
      const now = nowSeconds();
      if (metaNumber(this.sql, "quota_month") === month(now)) fail("quota", quotaDetail(2, true));
      const forwarder = this.forwarder();
      const known = [];
      const listed = /* @__PURE__ */ new Set();
      for (const item of items) {
        const name = trackName(item.track.index, item.track.serial);
        if (listed.has(name)) fail("invalid_request");
        listed.add(name);
        const t = one(this.sql, "SELECT idx, serial, kind, mid FROM tracks WHERE idx = ? AND serial = ?", item.track.index, item.track.serial) ?? fail("not_found");
        if (t.idx === idx || !pullMatchesKind(item, t.kind)) fail("invalid_request");
        known.push({ item, kind: t.kind, owner: this.sessionOf(t.idx) });
      }
      const existing = /* @__PURE__ */ __name((t) => one(this.sql, "SELECT * FROM pulls WHERE idx = ? AND t_idx = ? AND t_serial = ?", idx, t.index, t.serial), "existing");
      const fresh = known.filter((k) => existing(k.item.track) === void 0);
      const upgrade = known.reduce((n, k) => {
        const row = existing(k.item.track);
        if (row === void 0 || k.item.layer === void 0 || k.item.layer === row.layer) return n;
        return n + Math.max(0, bytesPerMinute(k.kind, k.item.layer) - bytesPerMinute(k.kind, row.layer));
      }, 0);
      const cost = fresh.reduce((n, k) => n + bytesPerMinute(k.kind, k.item.layer ?? 0), 0) + upgrade;
      if (cost > 0 && !await this.charge(cost)) fail("quota", quotaDetail(2, true));
      const mids2 = /* @__PURE__ */ new Map();
      let offer;
      try {
        for (const k of known) {
          const row = existing(k.item.track);
          if (row === void 0) continue;
          if (k.item.layer !== void 0 && k.item.layer !== row.layer) {
            await forwarder.layer(session, row.mid, ridOf(k.item.layer) ?? "l");
            run(this.sql, "UPDATE pulls SET layer = ? WHERE idx = ? AND mid = ?", k.item.layer, idx, row.mid);
          }
          mids2.set(trackName(k.item.track.index, k.item.track.serial), row.mid);
        }
        if (fresh.length > 0) {
          const got = await forwarder.pull(session, fresh.map((k) => {
            const rid = ridOf(k.item.layer), name = trackName(k.item.track.index, k.item.track.serial);
            return rid === void 0 ? { session: k.owner, name } : { session: k.owner, name, rid };
          }));
          offer = got.offer;
          fresh.forEach((k, i) => {
            const mid2 = got.mids[i] ?? "";
            run(
              this.sql,
              "INSERT OR REPLACE INTO pulls (idx, mid, t_idx, t_serial, layer, paid_until) VALUES (?, ?, ?, ?, ?, ?)",
              idx,
              mid2,
              k.item.track.index,
              k.item.track.serial,
              k.item.layer ?? 0,
              now + MINUTE
            );
            mids2.set(trackName(k.item.track.index, k.item.track.serial), mid2);
          });
        }
      } catch (e) {
        return this.forwarderFailed(e);
      }
      await this.schedule();
      const pulled = items.map((it) => ({ track: it.track, mid: mids2.get(trackName(it.track.index, it.track.serial)) ?? fail("retryable") }));
      return encodeSfuPullReply(offer === void 0 ? { pulled } : { pulled, offer });
    });
  }
  async renegotiate(cap, answer) {
    return reply(async () => {
      const idx = await this.seat(cap);
      const session = this.sessionOf(idx);
      this.seen(idx);
      try {
        await this.forwarder().renegotiate(session, answer);
      } catch (e) {
        return this.forwarderFailed(e);
      }
      return encodeSfuOk();
    });
  }
  async close(cap, closing) {
    return reply(async () => {
      const idx = await this.seat(cap);
      const session = this.sessionOf(idx);
      this.seen(idx);
      try {
        await this.forwarder().close(session, closing);
      } catch (e) {
        return this.forwarderFailed(e);
      }
      for (const mid2 of closing) {
        const t = one(this.sql, "SELECT idx, serial, kind, mid FROM tracks WHERE idx = ? AND mid = ?", idx, mid2);
        if (t !== void 0) await this.closeTrack(t);
        run(this.sql, "DELETE FROM pulls WHERE idx = ? AND mid = ?", idx, mid2);
      }
      await this.schedule();
      return encodeSfuOk();
    });
  }
  // ---- upkeep ----
  /** Settles the meter for pulls whose paid minute has run out, closes stale seats, and ends an expired room. */
  async alarm() {
    const now = nowSeconds();
    if (this.expiresAt() === 0) return;
    if (this.expiresAt() <= now) {
      await this.end();
      return;
    }
    for (const s of all(this.sql, "SELECT idx FROM sessions WHERE seen < ?", now - SFU_STALE_SECONDS)) await this.dropSeat(s.idx);
    const due = all(
      this.sql,
      "SELECT p.*, t.kind AS kind FROM pulls p JOIN tracks t ON t.idx = p.t_idx AND t.serial = p.t_serial WHERE p.paid_until <= ?",
      now
    );
    if (due.length > 0) {
      const cost = due.reduce((n, p) => n + bytesPerMinute(p.kind, p.layer), 0);
      if (await this.charge(cost)) {
        for (const p of due) run(this.sql, "UPDATE pulls SET paid_until = paid_until + ? WHERE idx = ? AND mid = ?", MINUTE, p.idx, p.mid);
      } else {
        setMeta(this.sql, "quota_month", month(now));
        await this.closePulls(all(this.sql, "SELECT * FROM pulls"));
      }
    }
    await this.schedule();
  }
  async charge(bytes) {
    const usage2 = this.env.USAGE;
    if (usage2 === void 0) return false;
    try {
      return await usage2.get(usage2.idFromName("meter")).mediaCharge(bytes, mediaBudgetBytes(this.env));
    } catch {
      return false;
    }
  }
  forwarderFailed(e) {
    if (e instanceof ForwarderError) fail("retryable");
    throw e;
  }
  /** Closes pulls at the forwarder, best effort per session, and forgets them. */
  async closePulls(rows) {
    const bySeat = /* @__PURE__ */ new Map();
    for (const r of rows) bySeat.set(r.idx, [...bySeat.get(r.idx) ?? [], r.mid]);
    const forwarder = forwarderOf(this.env);
    for (const [idx, mids2] of bySeat) {
      const s = one(this.sql, "SELECT session FROM sessions WHERE idx = ?", idx)?.session;
      if (s !== void 0 && forwarder !== void 0) {
        try {
          await forwarder.close(s, mids2);
        } catch {
        }
      }
      for (const mid2 of mids2) run(this.sql, "DELETE FROM pulls WHERE idx = ? AND mid = ?", idx, mid2);
    }
  }
  /** A published track ended: every other seat's pull of it closes too. */
  async closeTrack(t) {
    await this.closePulls(all(this.sql, "SELECT * FROM pulls WHERE t_idx = ? AND t_serial = ?", t.idx, t.serial));
    run(this.sql, "DELETE FROM tracks WHERE idx = ? AND serial = ?", t.idx, t.serial);
  }
  /** Closes a seat's session: its published tracks (and others' pulls of them) and its own pulls. */
  async dropSeat(idx) {
    const s = one(this.sql, "SELECT session FROM sessions WHERE idx = ?", idx)?.session;
    if (s === void 0) return;
    const tracks = all(this.sql, "SELECT idx, serial, kind, mid FROM tracks WHERE idx = ?", idx);
    const own = all(this.sql, "SELECT * FROM pulls WHERE idx = ?", idx);
    const published = tracks.map((t) => t.mid);
    for (const t of tracks) await this.closeTrack(t);
    const forwarder = forwarderOf(this.env);
    const mids2 = [...own.map((p) => p.mid), ...published];
    if (forwarder !== void 0 && mids2.length > 0) {
      try {
        await forwarder.close(s, mids2);
      } catch {
      }
    }
    run(this.sql, "DELETE FROM pulls WHERE idx = ?", idx);
    run(this.sql, "DELETE FROM sessions WHERE idx = ?", idx);
  }
  /** Ends the room: closes everything at the forwarder and deletes all it held. */
  async end() {
    for (const s of all(this.sql, "SELECT idx FROM sessions")) await this.dropSeat(s.idx);
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    await this.store.emptied();
    this.init();
    setMeta(this.sql, "ended", 1);
  }
};

// src/turn-backend.ts
var TURN_LEASE_SECONDS = 600;
var TURN_LEASE_BYTES = 3 * (SFU_BYTES_PER_MINUTE.audio + SFU_BYTES_PER_MINUTE.high) * (TURN_LEASE_SECONDS / 60);
var REPLY_MAX2 = 16384;
var EXPIRY_MARGIN_SECONDS = 15;
var json = /* @__PURE__ */ __name((status, body2) => new Response(body2 === void 0 ? null : JSON.stringify(body2), { status, headers: { "content-type": "application/json" } }), "json");
function turnEntry(reply2) {
  const servers = reply2?.iceServers;
  const list2 = Array.isArray(servers) ? servers : servers !== null && typeof servers === "object" ? [servers] : [];
  for (const s of list2) {
    if (typeof s.username !== "string" || typeof s.credential !== "string") continue;
    const raw = s.urls;
    const all2 = (Array.isArray(raw) ? raw : [raw]).filter((u) => typeof u === "string");
    const urls2 = all2.filter((u) => /^turns?:/.test(u)).slice(0, 8);
    if (urls2.length > 0) return { urls: urls2, username: s.username, credential: s.credential };
  }
  return void 0;
}
__name(turnEntry, "turnEntry");
var CloudflareTurn = class {
  constructor(base, keyId, token, budget, ledger, fetcher) {
    this.token = token;
    this.budget = budget;
    this.ledger = ledger;
    this.fetcher = fetcher;
    const b = new URL(base);
    if (b.protocol !== "https:" || b.username !== "" || b.password !== "" || b.search !== "" || b.hash !== "") throw new Error("bad TURN API base");
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(keyId)) throw new Error("bad TURN key id");
    this.url = `${b.href.replace(/\/+$/, "")}/turn/keys/${keyId}/credentials/generate-ice-servers`;
  }
  static {
    __name(this, "CloudflareTurn");
  }
  url;
  /** The Home's internal `POST /lease` (ADR-0221). */
  async fetch(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/lease") return json(404);
    let id;
    try {
      id = (await request.json()).request_id;
    } catch {
      return json(400);
    }
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return json(400);
    const reserved = await this.ledger.charge(id, TURN_LEASE_BYTES, this.budget);
    if (!reserved.ok) return json(429);
    if (reserved.lease !== void 0) return new Response(reserved.lease, { status: 200, headers: { "content-type": "application/json" } });
    let reply2;
    try {
      reply2 = await this.fetcher(new Request(this.url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(5e3),
        headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
        body: JSON.stringify({ ttl: TURN_LEASE_SECONDS })
      }));
    } catch {
      return json(502);
    }
    if (reply2.status !== 201 && reply2.status !== 200) return json(502);
    const text2 = await reply2.text();
    if (text2.length > REPLY_MAX2) return json(502);
    let entry;
    try {
      entry = turnEntry(JSON.parse(text2));
    } catch {
      return json(502);
    }
    if (entry === void 0) return json(502);
    const lease = JSON.stringify({ ...entry, expires_at: Math.floor(Date.now() / 1e3) + TURN_LEASE_SECONDS - EXPIRY_MARGIN_SECONDS });
    await this.ledger.keep(id, lease);
    return new Response(lease, { status: 200, headers: { "content-type": "application/json" } });
  }
};
function turnBackendOf(env) {
  if (env.MEDIA_TURN !== void 0) return env.MEDIA_TURN;
  const base = env.OM_REALTIME_API_BASE?.trim(), id = env.OM_REALTIME_TURN_KEY_ID?.trim(), token = env.OM_REALTIME_TURN_KEY_TOKEN?.trim();
  const usage2 = env.USAGE;
  if (!base || !id || !token || usage2 === void 0) return void 0;
  const api = env.REALTIME_API;
  const meter = /* @__PURE__ */ __name(() => usage2.get(usage2.idFromName("meter")), "meter");
  const ledger = {
    async charge(rid, bytes, budget) {
      try {
        return await meter().turnCharge(rid, bytes, budget);
      } catch {
        return { ok: false };
      }
    },
    async keep(rid, lease) {
      try {
        await meter().turnKeep(rid, lease);
      } catch {
      }
    }
  };
  try {
    return new CloudflareTurn(base, id, token, mediaBudgetBytes(env), ledger, api === void 0 ? (r) => fetch(r) : (r) => api.fetch(r));
  } catch {
    return void 0;
  }
}
__name(turnBackendOf, "turnBackendOf");

// src/push.ts
import { DurableObject as DurableObject2 } from "cloudflare:workers";
var SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
CREATE TABLE IF NOT EXISTS subs (label TEXT NOT NULL, id TEXT NOT NULL, endpoint TEXT NOT NULL, expires_at INTEGER NOT NULL, last_sent INTEGER NOT NULL DEFAULT 0, day INTEGER NOT NULL DEFAULT 0, day_count INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (label, id));
CREATE TABLE IF NOT EXISTS watches (sub TEXT NOT NULL, base TEXT NOT NULL, publication TEXT NOT NULL, log TEXT NOT NULL, page INTEGER NOT NULL, etag TEXT NOT NULL, more INTEGER NOT NULL, checked INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (sub, base, publication, log));
CREATE TABLE IF NOT EXISTS guest_labels (label TEXT PRIMARY KEY, guest TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS guest_days (guest TEXT PRIMARY KEY, day INTEGER NOT NULL, sent INTEGER NOT NULL);
`;
var MAX_FAILURES = 5;
var SEND_TIMEOUT_MS = 8e3;
var JWT_SECONDS = 6 * 3600;
var WATCH_INTERVAL_SECONDS = 30 * 60;
var WATCH_BATCH = 12;
var watchLabel = /* @__PURE__ */ __name((id) => `w:${id}`, "watchLabel");
var positive = /* @__PURE__ */ __name((v, fallback) => {
  const n = Number(v);
  return v !== void 0 && v.trim() !== "" && Number.isSafeInteger(n) && n >= 0 ? n : fallback;
}, "positive");
var pushPacing = /* @__PURE__ */ __name((env) => ({ minInterval: positive(env.OM_PUSH_MIN_INTERVAL_SECONDS, PUSH_LIMITS.minIntervalSeconds), perDay: positive(env.OM_PUSH_PER_DAY, PUSH_LIMITS.perDay) }), "pushPacing");
var extraPushHosts = /* @__PURE__ */ __name((env) => (env.OM_PUSH_HOSTS ?? "").split(",").map((h) => h.trim()).filter((h) => h !== ""), "extraPushHosts");
var utf84 = /* @__PURE__ */ __name((s) => new TextEncoder().encode(s), "utf8");
var part = /* @__PURE__ */ __name((o) => toBase64Url(utf84(JSON.stringify(o))), "part");
var PushHub = class extends DurableObject2 {
  static {
    __name(this, "PushHub");
  }
  sql;
  store;
  key;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA);
  }
  /** The Home's VAPID key: made on first use from the Worker's own randomness, kept only in this object's storage. Returns the public half. */
  vapid() {
    return this.key ??= this.loadVapid().catch((error) => {
      this.key = void 0;
      throw error;
    });
  }
  async loadVapid() {
    const saved = metaString(this.sql, "vapid_key");
    const pairRecord = saved === void 0 ? void 0 : JSON.parse(saved);
    let jwk = pairRecord?.jwk ?? metaString(this.sql, "vapid_jwk");
    let pub = pairRecord?.pub ?? metaString(this.sql, "vapid_pub");
    if (jwk === void 0 || pub === void 0) {
      const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      jwk = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
      pub = toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
    }
    const priv = await crypto.subtle.importKey("jwk", JSON.parse(jwk), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    if (saved === void 0) {
      this.ctx.storage.transactionSync(() => {
        setMeta(this.sql, "vapid_key", JSON.stringify({ jwk, pub }));
        run(this.sql, "DELETE FROM meta WHERE k IN ('vapid_jwk', 'vapid_pub')");
      });
    }
    return { priv, pub };
  }
  async publicKey() {
    return (await this.vapid()).pub;
  }
  /** `guest`: the hosted guest whose mailbox this is, and when its place ends. */
  async register(label, endpoint, subject, guest) {
    if (!checkPushEndpoint(endpoint, extraPushHosts(this.env)).ok) return { ok: false, error: "invalid_request" };
    const now = nowSeconds();
    run(this.sql, "DELETE FROM subs WHERE expires_at <= ?", now);
    const id = await pushSubscriptionId(endpoint);
    const expiresAt = Math.min(now + PUSH_LIMITS.lifetimeSeconds, guest?.until ?? Infinity);
    const have = one(this.sql, "SELECT COUNT(*) AS n FROM subs WHERE label = ? AND id = ?", label, id)?.n === 1;
    if (!have) {
      if ((one(this.sql, "SELECT COUNT(*) AS n FROM subs WHERE label = ?", label)?.n ?? 0) >= PUSH_LIMITS.perQueue) return { ok: false, error: "quota" };
      const [held2, most] = guest === void 0 ? [one(this.sql, "SELECT COUNT(*) AS n FROM subs WHERE label NOT IN (SELECT label FROM guest_labels)"), PUSH_LIMITS.perHome] : [one(this.sql, "SELECT COUNT(*) AS n FROM subs WHERE label IN (SELECT label FROM guest_labels WHERE guest = ?)", guest.id), GUEST_LIMITS.pushSubscriptions];
      if ((held2?.n ?? 0) >= most) return { ok: false, error: "quota" };
      run(this.sql, "INSERT INTO subs (label, id, endpoint, expires_at) VALUES (?, ?, ?, ?)", label, id, endpoint, expiresAt);
    } else {
      run(this.sql, "UPDATE subs SET expires_at = ?, failures = 0 WHERE label = ? AND id = ?", expiresAt, label, id);
    }
    if (guest !== void 0) run(this.sql, "INSERT OR REPLACE INTO guest_labels (label, guest) VALUES (?, ?)", label, guest.id);
    run(this.sql, "DELETE FROM guest_labels WHERE label NOT IN (SELECT label FROM subs)");
    setMeta(this.sql, "subject", subject);
    await this.vapid();
    return { ok: true, id, expiresAt };
  }
  async unregister(label, endpoint) {
    run(this.sql, "DELETE FROM subs WHERE label = ? AND id = ?", label, await pushSubscriptionId(endpoint));
  }
  /** A guest's place ended: its registrations go at once. */
  dropGuest(guest) {
    run(this.sql, "DELETE FROM subs WHERE label IN (SELECT label FROM guest_labels WHERE guest = ?)", guest);
    run(this.sql, "DELETE FROM guest_labels WHERE guest = ?", guest);
    run(this.sql, "DELETE FROM guest_days WHERE guest = ?", guest);
  }
  /**
   * How many of `wanted` pushes a guest may still have today: all its registrations together get what one of the owner's gets. Counted
   * apart from the registrations, so that registering again does not start the day over.
   */
  takeGuestPushes(guest, wanted, today, perDay) {
    run(this.sql, "DELETE FROM guest_days WHERE day < ?", today);
    const sent = one(this.sql, "SELECT sent FROM guest_days WHERE guest = ?", guest)?.sent ?? 0;
    const may = Math.max(0, Math.min(wanted, perDay - sent));
    if (may > 0) run(this.sql, "INSERT OR REPLACE INTO guest_days (guest, day, sent) VALUES (?, ?, ?)", guest, today, sent + may);
    return may;
  }
  /** Whether the guest's place is still live; what cannot be asked is not sent to (a push is only a hint). */
  async guestLive(guest, now) {
    const { GUESTS } = this.env;
    if (GUESTS === void 0) return false;
    let until;
    try {
      until = await GUESTS.get(GUESTS.idFromName("guests")).liveUntil(guest, now);
    } catch {
      return false;
    }
    if (until === 0) this.dropGuest(guest);
    return until !== 0;
  }
  get watchInterval() {
    return positive(this.env.OM_WATCH_INTERVAL_SECONDS, WATCH_INTERVAL_SECONDS);
  }
  get watchLoopback() {
    return this.env.OM_WATCH_LOOPBACK === "1";
  }
  /** Replaces what one device watches. An empty list ends it. */
  async watch(endpoint, watches, subject) {
    if (watches.some((w) => checkWatchBase(w.base, this.watchLoopback) === void 0)) return { ok: false, error: "invalid_request" };
    const id = await pushSubscriptionId(endpoint);
    if (watches.length === 0) {
      run(this.sql, "DELETE FROM watches WHERE sub = ?", id);
      run(this.sql, "DELETE FROM subs WHERE label = ? AND id = ?", watchLabel(id), id);
      return { ok: true, id, expiresAt: 0 };
    }
    const registered = await this.register(watchLabel(id), endpoint, subject);
    if (!registered.ok) return registered;
    const checked = new Map(all(this.sql, "SELECT base, publication, log, checked FROM watches WHERE sub = ?", id).map((r) => [`${r.base} ${r.publication} ${r.log}`, r.checked]));
    this.ctx.storage.transactionSync(() => {
      run(this.sql, "DELETE FROM watches WHERE sub = ?", id);
      for (const w of watches) {
        const base = checkWatchBase(w.base, this.watchLoopback);
        run(this.sql, "INSERT OR REPLACE INTO watches (sub, base, publication, log, page, etag, more, checked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, base, w.publication, w.log, w.page, w.etag ?? "", w.more === true ? 1 : 0, checked.get(`${base} ${w.publication} ${w.log}`) ?? nowSeconds());
      }
    });
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + this.watchInterval * 1e3);
    return registered;
  }
  /** One page of a watched log, or undefined when it is not there or could not be read. Never follows a redirect. */
  async readPage(row, page2, etag) {
    try {
      const log = row.log === "control" ? row.log : fromHex(row.log);
      const res = await fetch(`${row.base}${publicationPagePath(fromHex(row.publication), log, page2)}`, {
        redirect: "manual",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        ...etag === "" ? {} : { headers: { "if-none-match": `"${etag}"` } }
      });
      if (res.status !== 200 || res.body === null) {
        await res.body?.cancel();
        return res.status === 304 ? "same" : void 0;
      }
      const parts = [];
      let length = 0;
      for (const reader = res.body.getReader(); ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > PUBLICATION_PAGE_MAX_BYTES) {
          await reader.cancel();
          return void 0;
        }
        parts.push(value);
      }
      const bytes = new Uint8Array(length);
      parts.reduce((at, p) => {
        bytes.set(p, at);
        return at + p.length;
      }, 0);
      const now = toBase64Url(await sha256(bytes));
      return now === etag ? "same" : { etag: now, more: length > PUBLICATION_PAGE_MAX_BYTES / 2 };
    } catch {
      return void 0;
    }
  }
  /** Where the log stands now, if it has grown since `row` was last seen. */
  async grown(row) {
    const at = await this.readPage(row, row.page, row.etag);
    if (at === void 0) return void 0;
    const current = at === "same" ? { page: row.page, etag: row.etag, more: row.more === 1 } : { page: row.page, ...at };
    if (current.more) {
      const next = await this.readPage(row, row.page + 1, "");
      if (next !== void 0 && next !== "same") return { page: row.page + 1, ...next };
    }
    return at === "same" ? void 0 : current;
  }
  async alarm() {
    const now = nowSeconds();
    run(this.sql, "DELETE FROM subs WHERE expires_at <= ?", now);
    run(this.sql, "DELETE FROM watches WHERE NOT EXISTS (SELECT 1 FROM subs WHERE subs.id = watches.sub AND subs.label = 'w:' || watches.sub)");
    const rows = all(this.sql, "SELECT sub, base, publication, log, page, etag, more FROM watches ORDER BY checked LIMIT ?", WATCH_BATCH);
    const seen = /* @__PURE__ */ new Map();
    const wake = /* @__PURE__ */ new Set();
    for (const r of rows) {
      const key = [r.base, r.publication, r.log, r.page, r.etag, r.more].join(" ");
      let found = seen.get(key);
      if (found === void 0) seen.set(key, found = this.grown(r));
      const next = await found;
      run(this.sql, "UPDATE watches SET checked = ?, page = ?, etag = ?, more = ? WHERE sub = ? AND base = ? AND publication = ? AND log = ?", now, next?.page ?? r.page, next?.etag ?? r.etag, next?.more ?? r.more === 1 ? 1 : 0, r.sub, r.base, r.publication, r.log);
      if (next !== void 0) wake.add(r.sub);
    }
    for (const sub of wake) await this.notify(watchLabel(sub));
    const total = one(this.sql, "SELECT COUNT(*) AS n FROM watches")?.n ?? 0;
    if (total > 0) await this.ctx.storage.setAlarm(Date.now() + Math.max(1, Math.floor(this.watchInterval / Math.ceil(total / WATCH_BATCH))) * 1e3);
  }
  /** Something new arrived for `label` and no client is listening. Sends at most one empty push per registration per interval and per UTC day. */
  async notify(label) {
    const now = nowSeconds();
    const { minInterval, perDay } = pushPacing(this.env);
    const today = Math.floor(now / 86400);
    const rows = all(this.sql, "SELECT id, endpoint, expires_at, last_sent, day, day_count, failures FROM subs WHERE label = ?", label);
    let due = rows.filter((r) => r.expires_at > now && now - r.last_sent >= minInterval && (r.day !== today || r.day_count < perDay));
    if (due.length === 0) return;
    const guest = one(this.sql, "SELECT guest FROM guest_labels WHERE label = ?", label)?.guest;
    if (guest !== void 0) due = due.slice(0, this.takeGuestPushes(guest, due.length, today, perDay));
    if (due.length === 0) return;
    for (const r of due) run(this.sql, "UPDATE subs SET last_sent = ?, day = ?, day_count = ? WHERE label = ? AND id = ?", now, today, r.day === today ? r.day_count + 1 : 1, label, r.id);
    if (guest !== void 0 && !await this.guestLive(guest, now)) return;
    const { priv, pub } = await this.vapid();
    const subject = metaString(this.sql, "subject");
    if (subject === void 0) return;
    await Promise.all(due.map(async (r) => {
      const verdict = await this.send(r.endpoint, priv, pub, subject, now);
      if (verdict === "gone") run(this.sql, "DELETE FROM subs WHERE label = ? AND id = ?", label, r.id);
      else if (verdict === "failed") run(this.sql, r.failures + 1 >= MAX_FAILURES ? "DELETE FROM subs WHERE label = ? AND id = ?" : "UPDATE subs SET failures = failures + 1 WHERE label = ? AND id = ?", label, r.id);
      else if (r.failures > 0) run(this.sql, "UPDATE subs SET failures = 0 WHERE label = ? AND id = ?", label, r.id);
    }));
  }
  async send(endpoint, priv, pub, subject, now) {
    try {
      const head3 = part({ typ: "JWT", alg: "ES256" });
      const claims = part({ aud: new URL(endpoint).origin, exp: now + JWT_SECONDS, sub: subject });
      const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, utf84(`${head3}.${claims}`)));
      const res = await fetch(endpoint, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        headers: { Authorization: `vapid t=${head3}.${claims}.${toBase64Url(sig)}, k=${pub}`, TTL: String(PUSH_LIMITS.ttlSeconds), Urgency: "normal" }
      });
      await res.body?.cancel();
      if (res.status === 404 || res.status === 410) return "gone";
      return res.status >= 200 && res.status < 300 ? "sent" : "failed";
    } catch {
      return "failed";
    }
  }
};

// src/usage.ts
import { DurableObject as DurableObject3 } from "cloudflare:workers";
var ceilingOf = /* @__PURE__ */ __name((raw, fallback) => {
  const n = Number(raw);
  return raw !== void 0 && Number.isSafeInteger(n) && n > 0 ? n : fallback;
}, "ceilingOf");
var ceilings = /* @__PURE__ */ __name((env) => ({
  worker: ceilingOf(env.OM_USAGE_CEILING_WORKER, USAGE_CONFIG.workerRequestsPerDay),
  durable: ceilingOf(env.OM_USAGE_CEILING_DO, USAGE_CONFIG.durableObjectRequestsPerDay),
  rows: ceilingOf(env.OM_USAGE_CEILING_ROWS, USAGE_CONFIG.rowsWrittenPerDay),
  stored: ceilingOf(env.OM_USAGE_CEILING_BYTES, USAGE_CONFIG.storedBytes)
}), "ceilings");
var ratioOf = /* @__PURE__ */ __name((s, c) => Math.max(s.worker / c.worker, s.durable / c.durable, s.rows / c.rows, s.stored / c.stored), "ratioOf");
function classify(s, c) {
  const ratio = ratioOf(s, c);
  return ratio >= USAGE_CONFIG.hardRatio ? "hard" : ratio >= USAGE_CONFIG.softRatio ? "soft" : "healthy";
}
__name(classify, "classify");
function shedLevel(s, c) {
  const ratio = ratioOf(s, c);
  return ratio >= USAGE_CONFIG.hardRatio ? 3 : ratio >= USAGE_CONFIG.uploadRatio ? 2 : ratio >= USAGE_CONFIG.softRatio ? 1 : 0;
}
__name(shedLevel, "shedLevel");
function usageDocument(env, s) {
  const profile = profileOf(env);
  if (s === void 0) return { state: "unknown", profile };
  const c = ceilings(env);
  const metrics = [
    { name: "worker_requests", used: s.worker, ceiling: c.worker },
    { name: "durable_object_requests", used: s.durable, ceiling: c.durable }
  ];
  const more = [
    { name: "rows_written", used: s.rows, ceiling: c.rows },
    { name: "stored_bytes", used: s.stored, ceiling: c.stored }
  ];
  return { state: classify(s, c), billable_overage: "never", budget_remaining: 0, window_starts_at: s.day * DAY, resets_at: (s.day + 1) * DAY, metrics, more_metrics: more, profile };
}
__name(usageDocument, "usageDocument");
var LEASE_TABLE_MAX = 64;
var LEASE_TABLE_SECONDS = 600;
var UsageMeter = class extends DurableObject3 {
  static {
    __name(this, "UsageMeter");
  }
  sql;
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS usage_day (day INTEGER PRIMARY KEY, worker INTEGER NOT NULL, durable INTEGER NOT NULL)");
    if (!all(this.sql, "SELECT name FROM pragma_table_info('usage_day')").some((c) => c.name === "rows")) {
      this.sql.exec("ALTER TABLE usage_day ADD COLUMN rows INTEGER NOT NULL DEFAULT 0");
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS object_size (h TEXT PRIMARY KEY, bytes INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS media_month (month INTEGER PRIMARY KEY, bytes INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS media_lease (id TEXT PRIMARY KEY, outcome TEXT NOT NULL, expires_at INTEGER NOT NULL, at INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS media_turn_charge (id TEXT PRIMARY KEY, at INTEGER NOT NULL, lease TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS media_setting (k INTEGER PRIMARY KEY CHECK (k = 0), choice TEXT NOT NULL, limit_usd INTEGER NOT NULL)");
  }
  /** The owner's choice past the free allowance (ADR-0304 rule 4); `end` until the owner changes it. */
  mediaSettings() {
    const row = one(this.sql, "SELECT choice, limit_usd FROM media_setting WHERE k = 0");
    return parseMediaSettings(row === void 0 ? { past_allowance: "end" } : row.choice === "pay" ? { past_allowance: "pay", monthly_limit_usd: row.limit_usd } : { past_allowance: "end" }) ?? { pastAllowance: "end", monthlyLimitUsd: 0 };
  }
  setMediaSettings(s) {
    run(this.sql, "INSERT INTO media_setting (k, choice, limit_usd) VALUES (0, ?, ?) ON CONFLICT(k) DO UPDATE SET choice = excluded.choice, limit_usd = excluded.limit_usd", s.pastAllowance, s.monthlyLimitUsd);
  }
  /** The setting with this month's charge and budget, for the owner's settings page. */
  mediaState(baseBytes) {
    const s = this.mediaSettings();
    const d = new Date(nowSeconds() * 1e3);
    return { ...s, usedBytes: this.mediaUsed(), budgetBytes: mediaBudgetWith(baseBytes, s), resetsAt: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1e3 };
  }
  /**
   * Reserves one Cloudflare TURN lease against the media budget (ADR-0304 rule 6), once per request id. A retry finds its
   * reservation, is not charged again, and gets the lease already issued for it (ADR-0228 s4). Rows, and the short-lived
   * credential kept for that retry, go once the lease table's window has passed. Returns whether the lease may be issued.
   */
  turnCharge(id, bytes, budgetBytes) {
    const now = nowSeconds();
    run(this.sql, "DELETE FROM media_turn_charge WHERE at + ? < ?", LEASE_TABLE_SECONDS + LIMITS.skewSeconds, now);
    const row = one(this.sql, "SELECT lease FROM media_turn_charge WHERE id = ?", id);
    if (row !== void 0) return row.lease === null ? { ok: true } : { ok: true, lease: row.lease };
    if (!this.mediaCharge(bytes, budgetBytes)) return { ok: false };
    run(this.sql, "INSERT INTO media_turn_charge (id, at, lease) VALUES (?, ?, NULL)", id, now);
    return { ok: true };
  }
  /** Keeps the lease issued for a reserved request id, for its exact retry. */
  turnKeep(id, lease) {
    run(this.sql, "UPDATE media_turn_charge SET lease = ? WHERE id = ?", lease, id);
  }
  /** The recorded outcome of an attempt seen within the last 600 seconds plus the envelope skew, or null. Reads no budget. */
  leaseSeen(id) {
    const row = one(this.sql, "SELECT outcome, expires_at FROM media_lease WHERE id = ? AND at + ? >= ?", id, LEASE_TABLE_SECONDS + LIMITS.skewSeconds, nowSeconds());
    return row === void 0 ? null : { outcome: row.outcome, expires_at: row.expires_at };
  }
  /** Records or updates an attempt's outcome. The table holds at most 64 entries; the oldest leaves first. */
  leaseNote(id, outcome, expiresAt) {
    const now = nowSeconds();
    run(this.sql, "DELETE FROM media_lease WHERE at + ? < ?", LEASE_TABLE_SECONDS + LIMITS.skewSeconds, now);
    run(this.sql, "INSERT INTO media_lease (id, outcome, expires_at, at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET outcome = excluded.outcome, expires_at = excluded.expires_at", id, outcome, expiresAt, now);
    run(this.sql, "DELETE FROM media_lease WHERE id IN (SELECT id FROM media_lease ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?)", LEASE_TABLE_MAX);
  }
  today() {
    return Math.floor(nowSeconds() / DAY);
  }
  snapshot(day) {
    const r = all(this.sql, "SELECT worker, durable, rows FROM usage_day WHERE day = ?", day)[0];
    const stored = one(this.sql, "SELECT COALESCE(SUM(bytes), 0) AS n FROM object_size")?.n ?? 0;
    return { day, worker: r?.worker ?? 0, durable: r?.durable ?? 0, rows: r?.rows ?? 0, stored };
  }
  /**
   * An object's report (sql.ts): rows it wrote, and its database size (0 once it emptied itself). The report is one Durable Object request and
   * the meter writes a row for it (two when the size moved), all counted here. The meter does not report on itself.
   */
  noteStorage(h, rows, bytes) {
    if (!Number.isSafeInteger(rows) || rows < 0 || !Number.isSafeInteger(bytes) || bytes < 0) return;
    const before = one(this.sql, "SELECT bytes FROM object_size WHERE h = ?", h)?.bytes ?? 0;
    if (bytes !== before) {
      if (bytes === 0) run(this.sql, "DELETE FROM object_size WHERE h = ?", h);
      else run(this.sql, "INSERT INTO object_size (h, bytes) VALUES (?, ?) ON CONFLICT(h) DO UPDATE SET bytes = excluded.bytes", h, bytes);
    }
    const own = bytes === before ? 1 : 2;
    run(this.sql, "INSERT INTO usage_day (day, worker, durable, rows) VALUES (?, 0, 1, ?) ON CONFLICT(day) DO UPDATE SET durable = durable + 1, rows = rows + excluded.rows", this.today(), rows + own);
  }
  /**
   * Adds a running copy's tally (usage-batch.ts: one entry per UTC day, at most a few) and returns today's count including it. Entries for
   * a day more than a week old, or with counts that are not whole numbers, are ignored.
   */
  noteBatch(entries) {
    const day = this.today();
    for (const e of entries.slice(0, 4)) {
      if (!Number.isSafeInteger(e.day) || e.day < day - 7 || e.day > day + 1 || !Number.isSafeInteger(e.worker) || e.worker < 0 || !Number.isSafeInteger(e.durable) || e.durable < 0) continue;
      run(this.sql, "INSERT INTO usage_day (day, worker, durable, rows) VALUES (?, ?, ?, 1) ON CONFLICT(day) DO UPDATE SET worker = worker + excluded.worker, durable = durable + excluded.durable, rows = rows + 1", e.day, e.worker, e.durable);
    }
    run(this.sql, "DELETE FROM usage_day WHERE day < ?", day - 7);
    return this.snapshot(day);
  }
  /** Adds Durable Object calls a request made after it was noted (the per-device fan-out of a key fetch). Counts no Worker request. */
  charge(durableCalls) {
    if (!Number.isSafeInteger(durableCalls) || durableCalls <= 0) return;
    const day = this.today();
    run(this.sql, "INSERT INTO usage_day (day, worker, durable, rows) VALUES (?, 0, ?, 1) ON CONFLICT(day) DO UPDATE SET durable = durable + excluded.durable, rows = rows + 1", day, durableCalls);
  }
  /**
   * Charges group-call media sent through the forwarder against this UTC month's budget (ADR-0304 rule 3, ADR-0305 rule 8). `budgetBytes` is the free
   * budget; the owner's paid limit (rule 4) is added here. All or nothing: a charge that would pass the budget is refused and adds nothing. Returns whether it was charged. Months a year old or more are dropped.
   */
  mediaCharge(bytes, budgetBytes) {
    if (!Number.isSafeInteger(bytes) || bytes <= 0) return true;
    const d = new Date(nowSeconds() * 1e3);
    const month2 = d.getUTCFullYear() * 100 + d.getUTCMonth() + 1;
    const used = one(this.sql, "SELECT bytes FROM media_month WHERE month = ?", month2)?.bytes ?? 0;
    if (used + bytes > mediaBudgetWith(budgetBytes, this.mediaSettings())) return false;
    run(this.sql, "INSERT INTO media_month (month, bytes) VALUES (?, ?) ON CONFLICT(month) DO UPDATE SET bytes = bytes + excluded.bytes", month2, bytes);
    run(this.sql, "DELETE FROM media_month WHERE month < ?", month2 - 100);
    return true;
  }
  /** Bytes charged to media this UTC month. */
  mediaUsed() {
    const d = new Date(nowSeconds() * 1e3);
    return one(this.sql, "SELECT bytes FROM media_month WHERE month = ?", d.getUTCFullYear() * 100 + d.getUTCMonth() + 1)?.bytes ?? 0;
  }
};

// src/capabilities.ts
var sponsorshipOn = /* @__PURE__ */ __name((env) => env.GUESTS !== void 0 && env.OM_SPONSORSHIP !== "0" && admissionHashes(env).length > 0, "sponsorshipOn");
var devicesOn = /* @__PURE__ */ __name((env) => env.GUESTS !== void 0 && admissionHashes(env).length > 0, "devicesOn");
var reviewOn = /* @__PURE__ */ __name((env) => env.OM_REVIEW === "1" && env.GUESTS !== void 0 && admissionHashes(env).length > 0, "reviewOn");
var wakeOn = /* @__PURE__ */ __name((env) => env.OM_WAKE !== "0", "wakeOn");
var blobsOn = /* @__PURE__ */ __name((env) => env.BLOBS !== void 0 && env.OM_BLOB_SPOOL !== "0" && admissionHashes(env).length > 0, "blobsOn");
var poolOn = /* @__PURE__ */ __name((env) => blobsOn(env) && env.OM_STORE !== void 0, "poolOn");
var recoveryOn = /* @__PURE__ */ __name((env) => env.RECOVERY !== void 0 && env.OM_RECOVERY_STORE !== "0" && admissionHashes(env).length > 0, "recoveryOn");
var publicationsOn = /* @__PURE__ */ __name((env) => env.PUBLICATIONS !== void 0 && env.OM_PUBLICATIONS !== "0" && admissionHashes(env).length > 0, "publicationsOn");
var roomsOn = /* @__PURE__ */ __name((env) => env.ROOMS !== void 0 && env.OM_ROOMS !== "0" && admissionHashes(env).length > 0, "roomsOn");
var pushOn = /* @__PURE__ */ __name((env) => env.PUSH !== void 0 && env.OM_PUSH !== "0" && admissionHashes(env).length > 0, "pushOn");
var admissionHashes = /* @__PURE__ */ __name((env) => (env.OM_ADMISSION ?? "").split(",").map((h) => h.trim().toLowerCase()).filter((h) => /^[0-9a-f]{64}$/.test(h)), "admissionHashes");
var admissionConfigured = /* @__PURE__ */ __name((env) => (env.OM_ADMISSION ?? "").trim() !== "" || env.OM_ADMISSION_REQUIRED === "1", "admissionConfigured");
var sfuOn = /* @__PURE__ */ __name((env) => env.SFU !== void 0 && forwarderOf(env) !== void 0 && usageOn(env) && admissionHashes(env).length > 0, "sfuOn");
function mediaCapabilities(env) {
  if (turnBackendOf(env) === void 0 || env.OM_HARD_FREE_TIER !== "1" || !usageOn(env) || admissionHashes(env).length === 0) return void 0;
  const stun = (env.OM_MEDIA_STUN ?? "").split(",").map((url) => url.trim()).filter(Boolean);
  return parseMediaCapabilities({ stun_urls: stun });
}
__name(mediaCapabilities, "mediaCapabilities");
function capabilitiesDocument(env, recoveryScopeId) {
  const L = limitsOf(env);
  const media = mediaCapabilities(env);
  return {
    schema_version: 1,
    provider_id: env.OM_PROVIDER_ID ?? "om-reference-home",
    provider_kinds: ["relay", "key_material", "discovery_relay", "intro_gate", ...blobsOn(env) ? ["blob"] : [], ...recoveryOn(env) ? ["recovery"] : [], ...media === void 0 ? [] : ["media"]],
    durability_class: "durable",
    features: Object.values(FEATURES).filter((f) => (f !== FEATURES.relayWake && f !== FEATURES.relayPresence || wakeOn(env)) && (f !== FEATURES.admission && f !== FEATURES.relayRelease || admissionHashes(env).length > 0) && (f !== FEATURES.blobSpool || blobsOn(env)) && (f !== FEATURES.pool || poolOn(env)) && (f !== FEATURES.relayPush || pushOn(env)) && (f !== FEATURES.relayWatch || pushOn(env)) && (f !== FEATURES.relayPushGuest || pushOn(env) && sponsorshipOn(env)) && (f !== FEATURES.relayUsage || usageOn(env)) && (f !== FEATURES.recoveryStore || recoveryOn(env)) && (f !== FEATURES.mediaTurn || media !== void 0) && (f !== FEATURES.mediaSfu || sfuOn(env)) && (f !== FEATURES.sponsorship || sponsorshipOn(env)) && (f !== FEATURES.deviceAdmissions || devicesOn(env)) && (f !== FEATURES.publicationMirror || publicationsOn(env)) && (f !== FEATURES.roomFanout || roomsOn(env)) && (f !== FEATURES.reviewLinks || reviewOn(env))).sort(),
    ...media === void 0 ? {} : { media },
    api_versions: ["1"],
    health: "healthy",
    ...recoveryOn(env) && recoveryScopeId !== void 0 ? { recovery_scope_id: recoveryScopeId } : {},
    limits: {
      max_deposit_bytes: LIMITS.maxDepositBytes,
      max_queue_items: L.maxQueueItems,
      max_queue_bytes: L.maxQueueBytes,
      max_retention_seconds: LIMITS.maxRetentionSeconds,
      drain_page_items: LIMITS.drainPageItems,
      idempotency_horizon_seconds: LIMITS.idempotencySeconds,
      rotate_overlap_seconds: LIMITS.rotateOverlapSeconds,
      max_deposit_capabilities: L.maxDepositCapabilities,
      max_descriptor_bytes: LIMITS.maxDescriptorBytes,
      max_ticket_uses: LIMITS.maxTicketUses,
      ...sponsorshipOn(env) ? { max_guests: GUEST_LIMITS.maxGuests, max_passes_per_day: GUEST_LIMITS.passesPerDay, guest_grant_seconds: GUEST_LIMITS.grantSeconds, guest_max_queue_items: GUEST_LIMITS.maxQueueItems, guest_max_queue_bytes: GUEST_LIMITS.maxQueueBytes, guest_max_deposit_bytes: GUEST_LIMITS.maxDepositBytes, guest_resources: GUEST_LIMITS.resources, ...pushOn(env) ? { guest_push_subscriptions: GUEST_LIMITS.pushSubscriptions } : {} } : {},
      ...devicesOn(env) ? { max_device_admissions: MAX_DEVICE_ADMISSIONS } : {},
      ...blobsOn(env) ? { max_blob_spool_bytes: blobLimitsOf(env).maxBlobSpoolBytes, max_blob_bytes: blobLimitsOf(env).maxBlobBytes, max_blobs: blobLimitsOf(env).maxBlobs, blob_default_retention_seconds: LIMITS.defaultRetentionSeconds } : {},
      ...poolOn(env) ? { max_pool_bytes: POOL_LIMITS.maxPoolBytes, max_pool_object_bytes: POOL_LIMITS.maxObjectBytes, max_pool_objects: POOL_LIMITS.maxObjects } : {},
      ...recoveryOn(env) ? {
        max_recovery_record_bytes: L.maxRecoveryRecordBytes,
        max_recovery_records: L.maxRecoveryRecords,
        max_recovery_inboxes: L.maxRecoveryInboxes,
        recovery_put_rate: { burst: L.recoveryPutBurst, refill_seconds: L.recoveryPutRefillSeconds },
        recovery_get_rate: { burst: L.recoveryGetBurst, refill_seconds: L.recoveryGetRefillSeconds },
        recovery_failed_get_rate: { burst: L.recoveryFailedGetBurst, refill_seconds: L.recoveryFailedGetRefillSeconds },
        recovery_requests_per_day: L.recoveryRequestsPerDay,
        recovery_pending_requests: L.recoveryPendingRequests,
        recovery_pending_vetoes: L.recoveryPendingVetoes,
        recovery_pending_vetoes_per_request: L.recoveryPendingVetoesPerDigest,
        recovery_vetoes_per_hour: L.recoveryVetoesPerHour,
        recovery_pending_controller_vetoes_per_request: L.recoveryControllerVetoesPerDigest,
        recovery_post_rate: { burst: L.recoveryPostBurst, refill_seconds: L.recoveryPostRefillSeconds },
        recovery_drain_rate: { burst: L.recoveryDrainBurst, refill_seconds: L.recoveryDrainRefillSeconds },
        recovery_veto_read_rate: { burst: L.recoveryVetoReadBurst, refill_seconds: L.recoveryVetoReadRefillSeconds },
        max_recovery_object_bytes: L.maxRecoveryObjectBytes,
        recovery_item_retention_seconds: L.maxRetentionSeconds,
        recovery_record_retention_seconds: L.recoveryRecordRetentionSeconds,
        recovery_inbox_retention_seconds: L.recoveryInboxRetentionSeconds
      } : {},
      ...publicationsOn(env) ? { max_publications: LIMITS.maxPublications, max_publication_bytes: LIMITS.maxPublicationBytes, max_publication_page_bytes: PUBLICATION_PAGE_MAX_BYTES, publication_read_rate: { burst: LIMITS.publicationReadBurst, per_second: LIMITS.publicationReadRefillPerSecond } } : {},
      ...roomsOn(env) ? { max_rooms: LIMITS.maxRooms, max_room_devices: LIMITS.maxRoomDevices, max_room_bytes: LIMITS.maxRoomBytes, max_room_items: LIMITS.maxRoomItems, room_retention_seconds: LIMITS.defaultRetentionSeconds, room_read_rate: { burst: LIMITS.roomReadBurst, refill_seconds: LIMITS.roomReadRefillSeconds } } : {},
      ...pushOn(env) ? { push_subscriptions_per_queue: PUSH_LIMITS.perQueue, push_subscriptions_per_home: PUSH_LIMITS.perHome, push_lifetime_seconds: PUSH_LIMITS.lifetimeSeconds, push_min_interval_seconds: pushPacing(env).minInterval, push_per_day: pushPacing(env).perDay } : {},
      ...wakeOn(env) ? { wake_sockets_per_queue: LIMITS.maxWakeSockets, wake_auth_seconds: WAKE_AUTH_SECONDS } : {}
    },
    abuse_controls: {
      per_capability_deposit_rate: { burst: LIMITS.depositBurst, per_second: LIMITS.depositRefillPerSecond },
      one_time_prekey_fetch_throttle: { burst: LIMITS.fetchBurst, refill_seconds: LIMITS.fetchRefillSeconds },
      introgate_submit_rate: { burst: LIMITS.submitBurst, per_second: LIMITS.submitRefillPerSecond },
      ...blobsOn(env) ? { blob_put: "needs owner admission; the ciphertext digest is verified; bytes and count are bounded; the read capability is minted by the Home" } : {},
      object_shape_check: "deposits must be a SealedDeliveryEnvelope or a MessageRequest",
      replay: "exact-retry idempotent; a different object under the same (delivery_key_id, delivery_id) is rejected"
    },
    privacy_properties: {
      logs: "none: the Home keeps no request log and reads no network address",
      stores: "capability hashes, sealed ciphertext, signed public key material, opaque descriptors",
      never_stores: ["plaintext", "sender identity", "network address", "AccountID"]
    },
    security_properties: {
      authority: "none: a stored object is never account, device or relationship authority",
      bearer_capabilities: "carried in the request body or Authorization header only, never in a URL, cookie or log"
    },
    cost_state: { hard_free_tier_limits: env.OM_HARD_FREE_TIER === "1", ...profileOf(env) === "personal" ? { limits_profile: "personal" } : {} }
  };
}
__name(capabilitiesDocument, "capabilitiesDocument");

// src/http.ts
var CBOR = "application/cbor";
var BASE_HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "Retry-After, ETag, OM-Mailbox-Closes-At",
  "Vary": "Origin"
};
var preflight = /* @__PURE__ */ __name(() => new Response(null, {
  status: 204,
  headers: { ...BASE_HEADERS, "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS", "Access-Control-Allow-Headers": "authorization, content-type, om-admission, om-ciphertext-digest, if-match, if-none-match, om-request-id", "Access-Control-Max-Age": "86400" }
}), "preflight");
function ok(body2, contentType = CBOR, extra = {}) {
  return new Response(body2.length === 0 ? null : body2, { status: body2.length === 0 ? 204 : 200, headers: { ...extra, ...BASE_HEADERS, "Content-Type": contentType } });
}
__name(ok, "ok");
function okEtag(body2, etag, contentType = CBOR) {
  return new Response(body2.length === 0 ? null : body2, { status: body2.length === 0 ? 204 : 200, headers: { ...BASE_HEADERS, "Content-Type": contentType, ETag: `"${etag}"` } });
}
__name(okEtag, "okEtag");
function notModified(etag) {
  return new Response(null, { status: 304, headers: { ...BASE_HEADERS, ETag: `"${etag}"` } });
}
__name(notModified, "notModified");
function json2(value) {
  return new Response(JSON.stringify(value), { status: 200, headers: { ...BASE_HEADERS, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" } });
}
__name(json2, "json");
function privateJson(value) {
  return new Response(JSON.stringify(value), { status: 200, headers: { ...BASE_HEADERS, "Content-Type": "application/json" } });
}
__name(privateJson, "privateJson");
function fail2(name, opts = {}) {
  const headers = { ...BASE_HEADERS, "Content-Type": CBOR };
  if (opts.retryAfterSeconds !== void 0 && (name === "rate_limited" || name === "retryable")) headers["Retry-After"] = String(opts.retryAfterSeconds);
  return new Response(errorResponse(name, opts), { status: HTTP_STATUS[name], headers });
}
__name(fail2, "fail");
function fromReply(r) {
  return r.ok ? ok(r.body, CBOR, r.headers) : fail2(r.error, { ...r.retryAfterSeconds === void 0 ? {} : { retryAfterSeconds: r.retryAfterSeconds }, ...r.detail === void 0 ? {} : { detail: r.detail } });
}
__name(fromReply, "fromReply");
var DISCARD_BUDGET = 1024 * 1024;
async function readBody(request, max) {
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      while (total < max + DISCARD_BUDGET) {
        const rest = await reader.read();
        if (rest.done) break;
        total += rest.value.length;
      }
      await reader.cancel();
      return void 0;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
__name(readBody, "readBody");
function bearer(request) {
  const h = request.headers.get("authorization");
  if (h === null || !h.startsWith("Bearer ")) return void 0;
  try {
    const cap = fromBase64Url(h.slice(7).trim());
    return cap.length >= 16 && cap.length <= 96 ? cap : void 0;
  } catch {
    return void 0;
  }
}
__name(bearer, "bearer");

// src/review-page.ts
var STYLE = `
:root{color-scheme:light dark}body{font:16px/1.4 system-ui,sans-serif;max-width:32rem;margin:0 auto;padding:1rem}
label{display:block;margin:.75rem 0 .25rem}input,button{font:inherit;padding:.6rem;border-radius:.5rem;border:1px solid #888;box-sizing:border-box}
input:not([type=checkbox]){width:100%}button{margin-top:.75rem;min-height:2.75rem}
li{margin:.75rem 0;list-style:none}ul{padding:0}output{display:block;word-break:break-all;margin-top:.5rem}
`;
var SCRIPT = `
const $ = (id) => document.getElementById(id);
let secret = "";
const say = (t) => { $("status").textContent = t; };
const call = async (method, path, body) => {
  const r = await fetch(path, { method, headers: { "om-admission": secret, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(r.status === 401 ? "That setup secret is not right" : "That did not work (" + r.status + ")");
  return r.status === 204 ? null : r.json();
};
const b64 = (s) => btoa(s).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
const day = (t) => t === null ? "no expiry" : "until " + new Date(t * 1000).toLocaleDateString();
async function list() {
  const { links } = await call("GET", "/v1/review/links");
  $("links").replaceChildren(...links.map((l) => {
    const li = document.createElement("li");
    li.textContent = (l.label || "Link") + ": " + l.state + ", " + l.live + " of " + l.limit + " accounts, " + day(l.expires_at) + " ";
    if (l.state !== "revoked") {
      const b = document.createElement("button");
      b.textContent = "Revoke";
      b.onclick = () => { if (confirm("Revoke this link and end its accounts?")) run(async () => { await call("DELETE", "/v1/review/links/" + l.id); await list(); }); };
      li.append(b);
    }
    return li;
  }));
}
const run = (f) => { say(""); f().catch((e) => say(e.message)); };
$("unlock").onsubmit = (e) => { e.preventDefault(); secret = $("secret").value.trim(); run(async () => { await list(); $("unlock").hidden = true; $("main").hidden = false; }); };
$("new").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const days = Number($("days").value);
    const { token } = await call("POST", "/v1/review/links", { label: $("label").value.trim(), limit: Number($("limit").value), expires_at: $("forever").checked ? null : Math.floor(Date.now() / 1000) + days * 86400 });
    const link = $("app").value.trim().replace(/\\/+$/, "") + "/#test/" + token + "." + b64(location.origin);
    $("made").textContent = link;
    $("copy").hidden = false;
    $("copy").onclick = () => navigator.clipboard.writeText(link).then(() => say("Copied"));
    await list();
  });
};
`;
var escapeAttribute = /* @__PURE__ */ __name((s) => s.replace(/[&<>"]/g, (c) => `&#${String(c.charCodeAt(0))};`), "escapeAttribute");
function reviewPage(app) {
  const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test links</title><style nonce="${nonce}">${STYLE}</style></head>
<body><h1>Test links</h1>
<form id="unlock"><label for="secret">Setup secret</label><input id="secret" type="password" autocomplete="off" required><button>Open</button></form>
<div id="main" hidden>
<form id="new"><label for="app">App address</label><input id="app" type="url" value="${escapeAttribute(app)}" required><label for="label">Who is it for</label><input id="label" maxlength="40">
<label for="limit">Accounts at once</label><input id="limit" type="number" min="2" max="100" value="20" required>
<label for="days">Days it works</label><input id="days" type="number" min="1" max="365" value="14" required>
<label><input id="forever" type="checkbox"> No expiry (store review)</label><button>New link</button></form>
<output id="made"></output><button id="copy" type="button" hidden>Copy link</button>
<p>A link is shown only once</p><ul id="links"></ul></div>
<p id="status" role="status"></p><script nonce="${nonce}">${SCRIPT}<\/script></body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    }
  });
}
__name(reviewPage, "reviewPage");

// src/usage-batch.ts
var USAGE_BATCH_DEFAULT = 16;
var USAGE_BATCH_MAX_AGE_SECONDS = 30;
function batchSizeOf(raw) {
  const n = Number(raw);
  return raw !== void 0 && raw.trim() !== "" && Number.isSafeInteger(n) && n >= 1 && n <= 256 ? n : USAGE_BATCH_DEFAULT;
}
__name(batchSizeOf, "batchSizeOf");
var UsageBatch = class {
  constructor(size, maxAgeSeconds = USAGE_BATCH_MAX_AGE_SECONDS) {
    this.size = size;
    this.maxAgeSeconds = maxAgeSeconds;
  }
  static {
    __name(this, "UsageBatch");
  }
  pending = [];
  last;
  sentAt = 0;
  /**
   * Counts one request (one Worker request and `durable` routed calls). Returns the entries to send now, already taken out of the
   * tally, or undefined when the request stays in the tally. `near` is true when the last known state is soft or hard.
   */
  add(nowSeconds2, durable, force, near) {
    const day = Math.floor(nowSeconds2 / DAY);
    const open4 = this.pending.find((e) => e.day === day);
    const today = { day, worker: (open4?.worker ?? 0) + 1, durable: (open4?.durable ?? 0) + durable };
    this.pending = [...this.pending.filter((e) => e.day !== day), today];
    const send = force || near || this.size <= 1 || this.last === void 0 || this.last.day !== day || today.worker >= this.size || nowSeconds2 - this.sentAt >= this.maxAgeSeconds || this.pending.length > 1;
    if (!send) return void 0;
    const out = this.pending;
    this.pending = [];
    this.sentAt = nowSeconds2;
    return out;
  }
  /** The meter's answer to a send. */
  settle(snapshot) {
    this.last = snapshot;
  }
  /** A send that failed: its counts go back into the tally, to be sent with the next one. */
  restore(entries) {
    for (const e of entries) {
      const open4 = this.pending.find((p) => p.day === e.day);
      this.pending = [...this.pending.filter((p) => p.day !== e.day), { day: e.day, worker: e.worker + (open4?.worker ?? 0), durable: e.durable + (open4?.durable ?? 0) }];
    }
  }
  /** The best figure this copy has for `day`: the meter's last answer plus what is still in the tally. Undefined before any answer for that day. */
  view(day) {
    if (this.last === void 0 || this.last.day !== day) return void 0;
    const open4 = this.pending.find((e) => e.day === day);
    return { day, worker: this.last.worker + (open4?.worker ?? 0), durable: this.last.durable + (open4?.durable ?? 0), rows: this.last.rows, stored: this.last.stored };
  }
};

// src/blobs.ts
import { DurableObject as DurableObject4 } from "cloudflare:workers";
var CHUNK = 1024 * 1024;
var SCHEMA2 = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
CREATE TABLE IF NOT EXISTS blobs (id BLOB PRIMARY KEY, owner_hash TEXT NOT NULL, read_hash TEXT NOT NULL, len INTEGER NOT NULL, chunks INTEGER NOT NULL, digest BLOB NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS chunks (id BLOB NOT NULL, idx INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (id, idx));
CREATE TABLE IF NOT EXISTS ops (request_id TEXT PRIMARY KEY, fp TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uploads (id BLOB PRIMARY KEY, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pool (key TEXT PRIMARY KEY, len INTEGER NOT NULL, done INTEGER NOT NULL);
`;
var UPLOAD_GRACE_SECONDS = 3600;
var objectKey = /* @__PURE__ */ __name((id) => `spool/${toHex(id)}`, "objectKey");
var poolKey = /* @__PURE__ */ __name((n) => `pool/${n.pool}/${n.kind}/${n.id}`, "poolKey");
var BlobSpool = class extends DurableObject4 {
  static {
    __name(this, "BlobSpool");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA2);
  }
  get hard() {
    return this.env.OM_HARD_FREE_TIER === "1";
  }
  /** The per-spool secret the read capabilities derive from; created on first use and never leaves this object. */
  readSecret() {
    const row = one(this.sql, "SELECT v FROM meta WHERE k = 'spool_key'");
    if (row?.v) return new Uint8Array(row.v);
    const key = randomBytes(32);
    run(this.sql, "INSERT INTO meta (k, v) VALUES ('spool_key', ?)", key);
    return key;
  }
  async readCapFor(id, ownerHash) {
    const k = await crypto.subtle.importKey("raw", this.readSecret(), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, concat(utf82("OM-BLOB-READ-CAP-v1"), id, utf82(ownerHash))));
    return concat(id, mac);
  }
  usage() {
    const r = one(this.sql, "SELECT COUNT(*) AS n, SUM(len) AS b FROM blobs");
    return { count: r?.n ?? 0, bytes: r?.b ?? 0 };
  }
  async purge(now) {
    const gone = all(this.sql, "SELECT id FROM blobs WHERE chunks = 0 AND expires_at + ? < ?", LIMITS.skewSeconds, now).concat(all(this.sql, "SELECT id FROM uploads WHERE at + ? < ?", UPLOAD_GRACE_SECONDS, now));
    run(this.sql, "DELETE FROM chunks WHERE id IN (SELECT id FROM blobs WHERE expires_at + ? < ?)", LIMITS.skewSeconds, now);
    run(this.sql, "DELETE FROM blobs WHERE expires_at + ? < ?", LIMITS.skewSeconds, now);
    run(this.sql, "DELETE FROM ops WHERE expires_at < ?", now);
    run(this.sql, "DELETE FROM uploads WHERE at + ? < ?", UPLOAD_GRACE_SECONDS, now);
    await this.forget(gone.map((g) => new Uint8Array(g.id)));
  }
  /** Removes objects from the owner's bucket. A bucket the owner unbound keeps them; nothing here can reach it. */
  async forget(ids) {
    for (let i = 0; i < ids.length; i += 1e3) await this.env.OM_STORE?.delete(ids.slice(i, i + 1e3).map(objectKey));
  }
  async schedule() {
    const t = one(this.sql, "SELECT MIN(expires_at) + ? AS t FROM (SELECT expires_at FROM blobs UNION ALL SELECT at + ? AS expires_at FROM uploads)", LIMITS.skewSeconds, UPLOAD_GRACE_SECONDS)?.t;
    if (t === null || t === void 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.store.setAlarm(Math.max(Date.now() + 1e3, t * 1e3 + 1e3));
  }
  async alarm() {
    await this.purge(nowSeconds());
    await this.schedule();
  }
  async drop(row) {
    const id = new Uint8Array(row.id);
    run(this.sql, "DELETE FROM chunks WHERE id = ?", id);
    run(this.sql, "DELETE FROM blobs WHERE id = ?", id);
    if (row.chunks === 0) await this.forget([id]);
  }
  room(len) {
    const u = this.usage();
    const max = blobLimitsOf(this.env);
    if (u.count >= max.maxBlobs || u.bytes + len > max.maxBlobSpoolBytes) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
  }
  async putResponse(row) {
    return encodeBlobPutResponse({ readCap: await this.readCapFor(new Uint8Array(row.id), row.owner_hash), digest: new Uint8Array(row.digest), expiresAt: row.expires_at });
  }
  /**
   * Stores one ciphertext. `expected` is the digest the sender computed over it (OM-BLOB-CIPHERTEXT-HASH-v1); the Home
   * recomputes and refuses a mismatch, so a truncated or altered upload is never stored. The same owner capability with the
   * same bytes is an exact retry and returns the original answer; anything else under an existing locator is `invalid_request`.
   */
  put(req, expected) {
    return reply(async () => {
      const len = req.ciphertext.length;
      if (len > blobLimitsOf(this.env).maxBlobBytes) throw new HomeError("payload_too_large");
      let ttl = LIMITS.defaultRetentionSeconds;
      if (req.retentionSeconds !== void 0) {
        if (req.retentionSeconds < 1 || req.retentionSeconds > LIMITS.maxRetentionSeconds) throw new HomeError("invalid_request", { hint: "retention outside this Home's bound" });
        ttl = req.retentionSeconds;
      }
      const id = req.cap.slice(0, 16);
      const ownerHash = await capHash(req.cap);
      const fp = await fingerprint(req.cap, expected);
      const rid = await fingerprint(req.requestId);
      const seen = one(this.sql, "SELECT fp FROM ops WHERE request_id = ?", rid);
      if (seen && seen.fp !== fp) throw new HomeError("invalid_request", { hint: "request_id reused with different operation" });
      const now = nowSeconds();
      await this.purge(now);
      const existing = one(this.sql, "SELECT * FROM blobs WHERE id = ?", id);
      if (existing) {
        if (existing.owner_hash === ownerHash && equalBytes(new Uint8Array(existing.digest), expected)) return this.putResponse(existing);
        throw new HomeError("invalid_request", { hint: "locator in use" });
      }
      const got = await blobCiphertextDigest(req.ciphertext);
      if (!equalBytes(got, expected)) throw new HomeError("invalid_request", { hint: "ciphertext digest mismatch" });
      this.room(len);
      const bucket = this.env.OM_STORE;
      if (bucket) {
        run(this.sql, "INSERT OR REPLACE INTO uploads (id, at) VALUES (?, ?)", id, now);
        await this.schedule();
        await bucket.put(objectKey(id), req.ciphertext);
        const raced = one(this.sql, "SELECT * FROM blobs WHERE id = ?", id);
        if (raced) {
          if (raced.owner_hash === ownerHash && equalBytes(new Uint8Array(raced.digest), expected)) return this.putResponse(raced);
          throw new HomeError("invalid_request", { hint: "locator in use" });
        }
        this.room(len);
      }
      const readCap = await this.readCapFor(id, ownerHash);
      const row = { id, owner_hash: ownerHash, read_hash: await capHash(readCap), len, chunks: bucket ? 0 : Math.ceil(len / CHUNK), digest: got, expires_at: now + ttl };
      this.ctx.storage.transactionSync(() => {
        run(this.sql, "INSERT INTO blobs (id, owner_hash, read_hash, len, chunks, digest, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)", row.id, row.owner_hash, row.read_hash, row.len, row.chunks, row.digest, row.expires_at);
        for (let i = 0; i < row.chunks; i++) run(this.sql, "INSERT INTO chunks (id, idx, bytes) VALUES (?, ?, ?)", id, i, req.ciphertext.slice(i * CHUNK, (i + 1) * CHUNK));
        run(this.sql, "INSERT OR REPLACE INTO ops (request_id, fp, expires_at) VALUES (?, ?, ?)", rid, fp, now + LIMITS.idempotencySeconds);
        run(this.sql, "DELETE FROM uploads WHERE id = ?", id);
        run(this.sql, "DELETE FROM ops WHERE rowid <= (SELECT MAX(rowid) FROM ops) - ?", LIMITS.maxReplayRows);
      });
      await this.schedule();
      return encodeBlobPutResponse({ readCap, digest: got, expiresAt: row.expires_at });
    });
  }
  /** The row a presented capability opens, and which kind it is. A wrong capability and an absent locator answer alike (`not_found`): no existence oracle. */
  async open(locator, cap) {
    await this.purge(nowSeconds());
    const row = one(this.sql, "SELECT * FROM blobs WHERE id = ?", locator);
    const h = await capHash(cap);
    if (!row || !equalBytes(cap.slice(0, 16), locator)) throw new HomeError("not_found");
    const owner = row.owner_hash === h;
    if (!owner && row.read_hash !== h) throw new HomeError("not_found");
    return { row, owner };
  }
  /** The ciphertext, re-hashed against the digest stored at put: a blob that no longer matches is deleted and reported absent. */
  get(locator, cap) {
    return reply(async () => {
      const { row } = await this.open(locator, cap);
      if (nowSeconds() > row.expires_at) throw new HomeError("expired");
      const bytes = row.chunks === 0 ? new Uint8Array(await (await this.env.OM_STORE?.get(objectKey(locator)))?.arrayBuffer() ?? new ArrayBuffer(0)) : concat(...all(this.sql, "SELECT bytes FROM chunks WHERE id = ? ORDER BY idx", locator).map((c) => new Uint8Array(c.bytes)));
      if (bytes.length !== row.len || !equalBytes(await blobCiphertextDigest(bytes), new Uint8Array(row.digest))) {
        await this.drop(row);
        await this.schedule();
        throw new HomeError("not_found");
      }
      return bytes;
    });
  }
  /** Owner only. Deleting a blob that is already gone is success-equivalent (home-api: idempotent). */
  remove(locator, cap) {
    return reply(async () => {
      let opened;
      try {
        opened = await this.open(locator, cap);
      } catch (e) {
        if (e instanceof HomeError && e.errorName === "not_found") return new Uint8Array(0);
        throw e;
      }
      if (!opened.owner) throw new HomeError("unauthorized");
      await this.drop(opened.row);
      await this.schedule();
      return new Uint8Array(0);
    });
  }
  // --------------------------------------------------------------------------------------------- the storage pool (om.pool.v1)
  // Kept objects: no expiry, no capability of their own (the Worker admits the owner or one of their devices). The bytes are sealed
  // by the device; this object sees names, lengths and times.
  bucket() {
    const b = this.env.OM_STORE;
    if (!b) throw new HomeError("not_found");
    return b;
  }
  /** Stores or replaces one object. The space is counted before the bytes go out, so requests that run meanwhile cannot pass the cap. */
  poolPut(name, bytes) {
    return reply(async () => {
      const bucket = this.bucket();
      if (bytes.length === 0) throw new HomeError("invalid_request");
      if (bytes.length > POOL_LIMITS.maxObjectBytes) throw new HomeError("payload_too_large");
      const key = poolKey(name);
      const old = one(this.sql, "SELECT len, done FROM pool WHERE key = ?", key);
      const used = one(this.sql, "SELECT COUNT(*) AS n, SUM(len) AS b FROM pool");
      const held2 = Math.max(old?.len ?? 0, bytes.length);
      if (!old && (used?.n ?? 0) >= POOL_LIMITS.maxObjects || (used?.b ?? 0) - (old?.len ?? 0) + held2 > POOL_LIMITS.maxPoolBytes) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
      run(this.sql, "INSERT OR REPLACE INTO pool (key, len, done) VALUES (?, ?, ?)", key, held2, old?.done ?? 0);
      await bucket.put(key, bytes);
      run(this.sql, "UPDATE pool SET len = ?, done = 1 WHERE key = ?", bytes.length, key);
      return new Uint8Array(0);
    });
  }
  poolGet(name) {
    return reply(async () => {
      const got = await this.bucket().get(poolKey(name));
      if (!got) throw new HomeError("not_found");
      return new Uint8Array(await got.arrayBuffer());
    });
  }
  /** Idempotent. The row goes only once the object is gone, so a failed delete is still counted and can be tried again. */
  poolRemove(name) {
    return reply(async () => {
      const key = poolKey(name);
      await this.bucket().delete(key);
      run(this.sql, "DELETE FROM pool WHERE key = ?", key);
      return new Uint8Array(0);
    });
  }
  /** JSON: the pools held here, or the objects of one kind in one pool. A device that lost everything finds its lists this way. */
  poolList(of) {
    return reply(() => Promise.resolve(this.listed(of)));
  }
  listed(of) {
    this.bucket();
    if (!of) {
      const rows2 = all(this.sql, "SELECT DISTINCT substr(key, 6, 64) AS p FROM pool WHERE done = 1 ORDER BY p");
      return utf82(JSON.stringify({ pools: rows2.map((r) => r.p) }));
    }
    const prefix = `pool/${of.pool}/${of.kind}/`;
    const rows = all(this.sql, "SELECT key, len FROM pool WHERE done = 1 AND key >= ? AND key < ? ORDER BY key", prefix, `${prefix.slice(0, -1)}0`);
    return utf82(JSON.stringify({ objects: rows.map((r) => ({ id: r.key.slice(prefix.length), size: r.len })) }));
  }
};

// src/guests.ts
import { DurableObject as DurableObject5 } from "cloudflare:workers";
var DAY2 = 86400;
var attempt = /* @__PURE__ */ __name((f) => {
  try {
    return { ok: true, value: f() };
  } catch (e) {
    if (e instanceof HomeError) return { ok: false, error: e.errorName };
    throw e;
  }
}, "attempt");
var TELL_BATCH = 200;
var ENDED_DEVICE_SECONDS = 2 * GUEST_LIMITS.closureFloorSeconds;
var testerSeconds = /* @__PURE__ */ __name((env) => {
  const d = Number(env.OM_REVIEW_ACCOUNT_DAYS);
  return (Number.isInteger(d) && d >= 1 && d <= 30 ? d : TESTER_LIMITS.accountDays) * DAY2;
}, "testerSeconds");
var hex2 = /* @__PURE__ */ __name((n) => {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}, "hex");
var GuestRegistry = class extends DurableObject5 {
  static {
    __name(this, "GuestRegistry");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS passes (hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, minted_at INTEGER NOT NULL, adm TEXT, guest_id TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS guests (id TEXT PRIMARY KEY, adm TEXT NOT NULL UNIQUE, redeemed_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, removed_at INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS resources (guest_id TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (guest_id, key))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS days (day INTEGER PRIMARY KEY, redeemed INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS endings (guest_id TEXT PRIMARY KEY, ended_at INTEGER NOT NULL, moved INTEGER NOT NULL DEFAULT 0, told INTEGER NOT NULL DEFAULT 0)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS devices (adm TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, admitted_at INTEGER NOT NULL, removed_at INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS pass_makers (hash TEXT PRIMARY KEY, device_id TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS unapproved_passes (hash TEXT PRIMARY KEY)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS unapproved (guest_id TEXT PRIMARY KEY, keep_by INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS review_links (id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, label TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER, max_live INTEGER NOT NULL, revoked_at INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS testers (id TEXT PRIMARY KEY, adm TEXT NOT NULL UNIQUE, link_id TEXT NOT NULL, made_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, ended_at INTEGER)");
    if (one(this.sql, "SELECT 1 AS x FROM endings WHERE told = 1") !== void 0) void this.store.setAlarm(Date.now() + 1e3);
  }
  /** Owner, or one of the owner's devices (`maker`): one new single-use pass. Only its hash is kept. */
  mint(passHash, expiresAt, now, maker = "", unapproved = false) {
    return attempt(() => {
      this.mintNow(passHash, expiresAt, now);
      if (unapproved) run(this.sql, "INSERT OR IGNORE INTO unapproved_passes (hash) VALUES (?)", passHash);
      if (maker !== "") run(this.sql, "INSERT OR IGNORE INTO pass_makers (hash, device_id) VALUES (?, ?)", passHash, maker);
      return null;
    });
  }
  mintNow(passHash, expiresAt, now) {
    this.sql.exec("DELETE FROM passes WHERE expires_at + ? < ? AND adm IS NULL", DAY2, now);
    run(this.sql, "DELETE FROM pass_makers WHERE hash NOT IN (SELECT hash FROM passes WHERE adm IS NULL)");
    run(this.sql, "DELETE FROM unapproved_passes WHERE hash NOT IN (SELECT hash FROM passes WHERE adm IS NULL)");
    const open4 = one(this.sql, "SELECT COUNT(*) AS n FROM passes WHERE adm IS NULL AND expires_at >= ?", now)?.n ?? 0;
    if (open4 >= GUEST_LIMITS.maxOpenPasses) throw new HomeError("quota");
    if (expiresAt <= now) throw new HomeError("expired");
    run(this.sql, "INSERT OR IGNORE INTO passes (hash, expires_at, minted_at) VALUES (?, ?, ?)", passHash, Math.min(expiresAt, now + GUEST_LIMITS.maxPassSeconds), now);
  }
  /** A guest redeems a pass with the hash of an admission secret it made itself. A repeat with the same hash answers the same guest. */
  async redeem(passHash, admHash, now) {
    const out = attempt(() => this.redeemNow(passHash, admHash, now));
    if (out.ok) await this.schedule(now, false);
    return out;
  }
  redeemNow(passHash, admHash, now) {
    const pass = one(this.sql, "SELECT expires_at, adm, guest_id FROM passes WHERE hash = ?", passHash);
    if (pass === void 0) throw new HomeError("unauthorized");
    if (pass.adm !== null) {
      if (pass.adm === admHash && pass.guest_id !== null) {
        const g = one(this.sql, "SELECT expires_at FROM guests WHERE id = ?", pass.guest_id);
        if (g !== void 0) return { guest_id: pass.guest_id, expires_at: g.expires_at };
      }
      throw new HomeError("spent_token");
    }
    if (pass.expires_at < now) throw new HomeError("expired");
    const day = Math.floor(now / DAY2);
    const today = one(this.sql, "SELECT redeemed FROM days WHERE day = ?", day)?.redeemed ?? 0;
    const live = one(this.sql, "SELECT COUNT(*) AS n FROM guests WHERE removed_at IS NULL AND expires_at >= ? AND id NOT IN (SELECT guest_id FROM unapproved WHERE keep_by < ?)", now, now)?.n ?? 0;
    if (today >= GUEST_LIMITS.passesPerDay || live >= GUEST_LIMITS.maxGuests) throw new HomeError("quota");
    const id = hex2(16);
    const expiresAt = now + GUEST_LIMITS.grantSeconds;
    run(this.sql, "INSERT INTO guests (id, adm, redeemed_at, expires_at) VALUES (?, ?, ?, ?)", id, admHash, now, expiresAt);
    run(this.sql, "UPDATE passes SET adm = ?, guest_id = ? WHERE hash = ?", admHash, id, passHash);
    if (one(this.sql, "SELECT 1 AS x FROM unapproved_passes WHERE hash = ?", passHash) !== void 0) run(this.sql, "INSERT INTO unapproved (guest_id, keep_by) VALUES (?, ?)", id, now + GUEST_LIMITS.unapprovedSeconds);
    run(this.sql, "INSERT INTO days (day, redeemed) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET redeemed = redeemed + 1", day);
    run(this.sql, "DELETE FROM days WHERE day < ?", day - 2);
    return { guest_id: id, expires_at: expiresAt };
  }
  list(now) {
    return all(this.sql, "SELECT id, redeemed_at, expires_at, removed_at FROM guests ORDER BY redeemed_at DESC LIMIT 64").map((g) => ({ guest_id: g.id, redeemed_at: g.redeemed_at, expires_at: g.expires_at, state: g.removed_at !== null ? "removed" : g.expires_at < now || this.lapsed(g.id, now) ? "expired" : "live" }));
  }
  lapsed(guestId, now) {
    return one(this.sql, "SELECT 1 AS x FROM unapproved WHERE guest_id = ? AND keep_by < ?", guestId, now) !== void 0;
  }
  /**
   * The owner let the person behind this place into a group (`keep`), or turned their request down (ADR-0453). Turning down only ends
   * a place nobody has approved yet, and closes nothing: the person is not told, and someone else's yes later still brings it back.
   */
  async settle(guestId, keep, now) {
    if (keep) {
      run(this.sql, "DELETE FROM unapproved WHERE guest_id = ?", guestId);
      return;
    }
    run(this.sql, "UPDATE unapproved SET keep_by = MIN(keep_by, ?) WHERE guest_id = ?", now - 1, guestId);
    if (this.lapsed(guestId, now)) await this.dropPush(guestId);
  }
  /** The live guest this admission secret's hash belongs to: it may register push for its own mailboxes until `expires_at`. */
  guestOf(admHash, now) {
    const id = one(this.sql, "SELECT id FROM guests WHERE adm = ?", admHash)?.id;
    const until = id === void 0 ? 0 : this.liveUntil(id, now);
    return id === void 0 || until === 0 ? false : { guest_id: id, expires_at: until };
  }
  /** When this guest's place ends, or 0 if it is not live now (removed, left, run out, turned down or unapproved too long). */
  liveUntil(guestId, now) {
    const g = one(this.sql, "SELECT expires_at, removed_at FROM guests WHERE id = ?", guestId);
    return g === void 0 || g.removed_at !== null || g.expires_at <= now || this.lapsed(guestId, now) ? 0 : g.expires_at;
  }
  /**
   * A guest's push registrations end with its place, not with the 30-day floor its mailboxes keep. A failure holds nothing up: the hub asks
   * whether the place is live before each send, and no registration outlasts the grant.
   */
  async dropPush(guestId) {
    const { PUSH } = this.env;
    try {
      if (PUSH !== void 0) await PUSH.get(PUSH.idFromName("hub")).dropGuest(guestId);
    } catch {
    }
  }
  /** The owner removes a guest. Nothing the guest already holds is closed: deposits and drains continue for the 30-day floor (R-266). */
  async remove(guestId, now) {
    run(this.sql, "UPDATE guests SET removed_at = ? WHERE id = ? AND removed_at IS NULL", now, guestId);
    if (one(this.sql, "SELECT 1 AS x FROM guests WHERE id = ?", guestId) !== void 0) this.ended(guestId, now, false);
    await this.tell(now);
  }
  /**
   * The guest leaves with its own secret. `moved`: it finished setting up elsewhere and its new route is already published to its contacts
   * (ADR-0354 decision 8), so its queues answer deposits with a typed `moved` from now on. A guest whose place already ended may still say so.
   */
  async release(admHash, now, moved = false) {
    const g = one(this.sql, "SELECT id FROM guests WHERE adm = ?", admHash);
    if (g === void 0) return;
    run(this.sql, "UPDATE guests SET removed_at = ? WHERE id = ? AND removed_at IS NULL", now, g.id);
    this.ended(g.id, now, moved);
    await this.tell(now);
  }
  /** Records that a guest's place ended: the earliest end counts, and `moved` only ever turns on. Either change has to be told again. */
  ended(guestId, at, moved) {
    run(this.sql, `INSERT INTO endings (guest_id, ended_at, moved, told) VALUES (?, ?, ?, 0) ON CONFLICT(guest_id) DO UPDATE SET
      told = CASE WHEN excluded.ended_at < endings.ended_at OR excluded.moved > endings.moved THEN 0 ELSE endings.told END,
      ended_at = MIN(endings.ended_at, excluded.ended_at), moved = MAX(endings.moved, excluded.moved)`, guestId, at, moved ? 1 : 0);
  }
  /**
   * Tells everything made by every guest whose place ended (and that has not been told) when it closes, and its queues whether the guest
   * moved. Grants that ran out are noticed here too. What cannot be reached now is tried again by the alarm, so the floor never depends on one call.
   */
  async tell(now) {
    for (const g of all(this.sql, "SELECT id, expires_at FROM (SELECT id, expires_at FROM guests UNION ALL SELECT id, expires_at FROM testers) WHERE expires_at <= ? AND id NOT IN (SELECT guest_id FROM endings)", now)) this.ended(g.id, g.expires_at, false);
    let failed = false;
    for (const e of all(this.sql, "SELECT guest_id, ended_at, moved FROM endings WHERE told < 2 LIMIT 16")) {
      try {
        if (one(this.sql, "SELECT 1 AS x FROM devices WHERE id = ?", e.guest_id) !== void 0) {
          for (const r of all(this.sql, "SELECT key FROM resources WHERE guest_id = ? LIMIT ?", e.guest_id, TELL_BATCH)) {
            await this.tellOne(r.key, e);
            run(this.sql, "DELETE FROM resources WHERE guest_id = ? AND key = ?", e.guest_id, r.key);
          }
          if (one(this.sql, "SELECT 1 AS x FROM resources WHERE guest_id = ?", e.guest_id) !== void 0) {
            failed = true;
            continue;
          }
        } else {
          await this.dropPush(e.guest_id);
          for (const r of all(this.sql, "SELECT key FROM resources WHERE guest_id = ?", e.guest_id)) await this.tellOne(r.key, e);
        }
        run(this.sql, "UPDATE endings SET told = 2 WHERE guest_id = ? AND ended_at = ? AND moved = ?", e.guest_id, e.ended_at, e.moved);
      } catch {
        failed = true;
      }
    }
    await this.schedule(now, failed);
  }
  /** A resource key names its kind: `q:` queue, `k:` key pool, `d:` descriptor, `i:` introduction service. */
  async tellOne(key, e) {
    const { QUEUES, KEYS, DESCRIPTORS, INTRO } = this.env;
    if (key.startsWith("q:")) await QUEUES.get(QUEUES.idFromName(key)).guestEnded(e.ended_at, e.moved === 1, e.guest_id);
    else if (key.startsWith("k:")) await KEYS.get(KEYS.idFromName(key)).guestEnded(e.ended_at, e.guest_id);
    else if (key.startsWith("d:")) await DESCRIPTORS.get(DESCRIPTORS.idFromName(key)).guestEnded(e.ended_at, e.guest_id);
    else if (key.startsWith("i:")) await INTRO.get(INTRO.idFromName(key)).guestEnded(e.ended_at, e.guest_id);
  }
  /** The next moment something has to be told: a grant running out, or a retry of something that could not be reached. */
  async schedule(now, retry) {
    const waiting = one(this.sql, "SELECT 1 AS x FROM endings WHERE told < 2") !== void 0;
    const next = one(this.sql, "SELECT MIN(expires_at) AS t FROM (SELECT id, expires_at FROM guests UNION ALL SELECT id, expires_at FROM testers) WHERE expires_at > ? AND id NOT IN (SELECT guest_id FROM endings)", now)?.t ?? void 0;
    const due = retry || waiting ? now + 60 : next;
    if (due === void 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.store.setAlarm(due * 1e3 + 1e3);
  }
  async alarm() {
    await this.tell(Math.floor(Date.now() / 1e3));
  }
  // ------------------------------------------------------------------------------------------------ the owner's devices (ADR-0377)
  /** The holder of the main secret admits one linked device by the hash of a secret that device made. A repeat is answered alike; an ended one stays ended. */
  admitDevice(admHash, now) {
    return attempt(() => {
      run(this.sql, "DELETE FROM endings WHERE told = 2 AND guest_id IN (SELECT id FROM devices WHERE removed_at < ?)", now - ENDED_DEVICE_SECONDS);
      run(this.sql, "DELETE FROM devices WHERE removed_at < ? AND id NOT IN (SELECT guest_id FROM endings)", now - ENDED_DEVICE_SECONDS);
      const known = one(this.sql, "SELECT removed_at FROM devices WHERE adm = ?", admHash);
      if (known !== void 0) {
        if (known.removed_at !== null) throw new HomeError("revoked");
        return null;
      }
      const live = one(this.sql, "SELECT COUNT(*) AS n FROM devices WHERE removed_at IS NULL")?.n ?? 0;
      if (live >= MAX_DEVICE_ADMISSIONS) throw new HomeError("quota");
      run(this.sql, "INSERT INTO devices (adm, id, admitted_at) VALUES (?, ?, ?)", admHash, hex2(16), now);
      return null;
    });
  }
  devices() {
    return all(this.sql, "SELECT adm, admitted_at, removed_at FROM devices ORDER BY admitted_at DESC LIMIT 64").map((d) => ({ admission_hash: d.adm, admitted_at: d.admitted_at, state: d.removed_at === null ? "live" : "removed" }));
  }
  /** Ends a device's admission: nothing new from now on, its unused passes are void, its queues take no more deposits and close after the 30-day floor. Unknown or already ended: nothing to do. */
  async removeDevice(admHash, now) {
    const d = one(this.sql, "SELECT id, removed_at FROM devices WHERE adm = ?", admHash);
    if (d === void 0) return;
    if (d.removed_at === null) {
      run(this.sql, "UPDATE devices SET removed_at = ? WHERE adm = ?", now, admHash);
      run(this.sql, "DELETE FROM passes WHERE adm IS NULL AND hash IN (SELECT hash FROM pass_makers WHERE device_id = ?)", d.id);
      run(this.sql, "DELETE FROM pass_makers WHERE device_id = ?", d.id);
      this.ended(d.id, now, true);
    }
    await this.tell(now);
  }
  /** The id of the live device this secret's hash belongs to. */
  deviceOf(admHash) {
    return one(this.sql, "SELECT id FROM devices WHERE adm = ? AND removed_at IS NULL", admHash)?.id ?? false;
  }
  // ------------------------------------------------------------------------------------------------ review links and testers (ADR-0461)
  /** The owner makes a link. Only the hash of its token is kept. */
  makeLink(tokenHash, label, expiresAt, limit, now) {
    return attempt(() => {
      if (expiresAt !== null && expiresAt <= now) throw new HomeError("expired");
      run(this.sql, "DELETE FROM review_links WHERE COALESCE(revoked_at, expires_at) < ? AND id NOT IN (SELECT link_id FROM testers)", now - GUEST_LIMITS.closureFloorSeconds);
      if ((one(this.sql, "SELECT COUNT(*) AS n FROM review_links WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)", now)?.n ?? 0) >= TESTER_LIMITS.maxLinks) throw new HomeError("quota");
      const id = hex2(16);
      run(this.sql, "INSERT INTO review_links (id, hash, label, created_at, expires_at, max_live) VALUES (?, ?, ?, ?, ?, ?)", id, tokenHash, label, now, expiresAt, limit);
      return { id };
    });
  }
  links(now) {
    return all(
      this.sql,
      "SELECT l.id, l.label, l.created_at, l.expires_at, l.max_live, l.revoked_at, (SELECT COUNT(*) FROM testers t WHERE t.link_id = l.id AND t.ended_at IS NULL AND t.expires_at > ?) AS live FROM review_links l ORDER BY l.created_at DESC LIMIT 64",
      now
    ).map((l) => ({ id: l.id, label: l.label, created_at: l.created_at, expires_at: l.expires_at, limit: l.max_live, live: l.live, state: l.revoked_at !== null ? "revoked" : l.expires_at !== null && l.expires_at <= now ? "expired" : "live" }));
  }
  /**
   * Revoking a link: no new accounts, and every account it made ends at once (creates nothing more). Their mailboxes close after the
   * same 30-day floor as a guest's (R-266): the floor is not skipped for testers.
   */
  async revokeLink(id, now) {
    run(this.sql, "UPDATE review_links SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", now, id);
    for (const t of all(this.sql, "SELECT id FROM testers WHERE link_id = ? AND ended_at IS NULL", id)) this.endTester(t.id, now);
    await this.tell(now);
  }
  endTester(id, now) {
    run(this.sql, "UPDATE testers SET ended_at = ? WHERE id = ? AND ended_at IS NULL", now, id);
    this.ended(id, now, false);
  }
  /** One tester account from a link's token. A repeat with the same hash answers the same account; at the link's limit the oldest ends. */
  async redeemReview(tokenHash, admHash, now) {
    const out = attempt(() => this.redeemReviewNow(tokenHash, admHash, now));
    if (out.ok) await this.tell(now);
    return out;
  }
  redeemReviewNow(tokenHash, admHash, now) {
    const link = one(this.sql, "SELECT id, expires_at, max_live, revoked_at FROM review_links WHERE hash = ?", tokenHash);
    if (link === void 0) throw new HomeError("unauthorized");
    if (link.revoked_at !== null) throw new HomeError("revoked");
    if (link.expires_at !== null && link.expires_at <= now) throw new HomeError("expired");
    const known = one(this.sql, "SELECT id, link_id, expires_at, ended_at FROM testers WHERE adm = ?", admHash);
    if (known !== void 0) {
      if (known.link_id !== link.id || known.ended_at !== null || known.expires_at <= now) throw new HomeError("revoked");
      return { tester_id: known.id, expires_at: known.expires_at };
    }
    run(this.sql, "DELETE FROM resources WHERE guest_id IN (SELECT id FROM testers WHERE COALESCE(ended_at, expires_at) < ?)", now - ENDED_DEVICE_SECONDS);
    run(this.sql, "DELETE FROM endings WHERE told = 2 AND guest_id IN (SELECT id FROM testers WHERE COALESCE(ended_at, expires_at) < ?)", now - ENDED_DEVICE_SECONDS);
    run(this.sql, "DELETE FROM testers WHERE COALESCE(ended_at, expires_at) < ? AND id NOT IN (SELECT guest_id FROM endings)", now - ENDED_DEVICE_SECONDS);
    const live = all(this.sql, "SELECT id FROM testers WHERE link_id = ? AND ended_at IS NULL AND expires_at > ? ORDER BY made_at, rowid", link.id, now);
    for (const t of live.slice(0, Math.max(0, live.length - link.max_live + 1))) this.endTester(t.id, now);
    const id = hex2(16);
    const own = now + testerSeconds(this.env);
    const expiresAt = link.expires_at === null ? own : Math.min(own, link.expires_at);
    run(this.sql, "INSERT INTO testers (id, adm, link_id, made_at, expires_at) VALUES (?, ?, ?, ?, ?)", id, admHash, link.id, now, expiresAt);
    return { tester_id: id, expires_at: expiresAt };
  }
  /** The id of the live tester account this secret's hash belongs to. */
  testerOf(admHash, now) {
    return one(this.sql, "SELECT id FROM testers WHERE adm = ? AND ended_at IS NULL AND expires_at > ?", admHash, now)?.id ?? false;
  }
  /** What a tester account is told about itself, so the app can say it ended. Undefined: not a tester's secret. */
  testerState(admHash, now) {
    const t = one(this.sql, "SELECT expires_at, ended_at FROM testers WHERE adm = ?", admHash);
    return t === void 0 ? void 0 : { state: t.ended_at === null && t.expires_at > now ? "live" : "ended", expires_at: t.expires_at };
  }
  /**
   * May this admission secret create this resource, as one of the owner's devices (the owner's ordinary limits), as a tester where
   * `testers` (a guest's small limits), or where `guests`, as a guest?
   */
  admit(admHash, key, now, guests2 = true, testers = false) {
    const device = this.deviceOf(admHash);
    if (device !== false) {
      run(this.sql, "INSERT OR IGNORE INTO resources (guest_id, key) VALUES (?, ?)", device, key);
      return { id: device, guest: false };
    }
    const tester = testers ? this.testerOf(admHash, now) : false;
    if (tester !== false) return this.count(tester, key, TESTER_LIMITS.resources) ? { id: tester, guest: true } : false;
    const id = guests2 ? this.admitGuest(admHash, key, now) : false;
    return id === false ? false : { id, guest: true };
  }
  /** Answers the guest's id if it may. A new resource counts against the guest's budget; the same one again is free. */
  admitGuest(admHash, key, now) {
    const g = one(this.sql, "SELECT id, expires_at, removed_at FROM guests WHERE adm = ?", admHash);
    if (g === void 0 || g.removed_at !== null || g.expires_at < now || this.lapsed(g.id, now)) return false;
    return this.count(g.id, key, GUEST_LIMITS.resources) ? g.id : false;
  }
  /** Counts a new resource against a budget; the same one again is free. */
  count(id, key, budget) {
    if (one(this.sql, "SELECT 1 AS x FROM resources WHERE guest_id = ? AND key = ?", id, key) !== void 0) return true;
    if ((one(this.sql, "SELECT COUNT(*) AS n FROM resources WHERE guest_id = ?", id)?.n ?? 0) >= budget) return false;
    run(this.sql, "INSERT INTO resources (guest_id, key) VALUES (?, ?)", id, key);
    return true;
  }
};

// src/descriptors.ts
import { DurableObject as DurableObject6 } from "cloudflare:workers";

// src/guest-made.ts
function noteMaker(sql, maker) {
  if (getMeta(sql, "maker") === maker) return;
  setMeta(sql, "maker", maker);
  run(sql, "DELETE FROM meta WHERE k = 'closes_at'");
}
__name(noteMaker, "noteMaker");
function noteEnding(sql, endedAt, guestId) {
  if (metaString(sql, "owner") === void 0) return false;
  const maker = metaString(sql, "maker");
  if (maker !== void 0 && maker !== guestId) return false;
  const at = endedAt + GUEST_LIMITS.closureFloorSeconds;
  const known = closesAt(sql);
  setMeta(sql, "closes_at", known === void 0 ? at : Math.min(known, at));
  return true;
}
__name(noteEnding, "noteEnding");
function closesAt(sql) {
  const at = metaNumber(sql, "closes_at", -1);
  return at < 0 ? void 0 : at;
}
__name(closesAt, "closesAt");
function closed(sql) {
  const at = closesAt(sql);
  return at !== void 0 && nowSeconds() >= at;
}
__name(closed, "closed");

// src/descriptors.ts
var SCHEMA3 = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
CREATE TABLE IF NOT EXISTS ops (request_id TEXT PRIMARY KEY, fp TEXT NOT NULL, expires_at INTEGER NOT NULL);
`;
var DescriptorStore = class extends DurableObject6 {
  static {
    __name(this, "DescriptorStore");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA3);
  }
  async schedule() {
    const until = metaNumber(this.sql, "keep_until", 0);
    const closes = metaNumber(this.sql, "revoked") === 1 ? void 0 : closesAt(this.sql);
    const due = [until > 0 ? until + LIMITS.skewSeconds : void 0, closes].filter((t) => t !== void 0);
    if (due.length > 0) await this.store.setAlarm(Math.min(...due) * 1e3);
  }
  /** The guest who made this descriptor has left (guests.ts): it stays for the 30-day floor, then is revoked (R-266). */
  async guestEnded(endedAt, guestId) {
    if (noteEnding(this.sql, endedAt, guestId)) await this.schedule();
  }
  closeIfDue() {
    if (metaNumber(this.sql, "revoked") !== 1 && closed(this.sql)) this.tombstone();
  }
  tombstone() {
    setMeta(this.sql, "revoked", 1);
    run(this.sql, "DELETE FROM meta WHERE k = 'body'");
    if (metaNumber(this.sql, "keep_until", 0) === 0) setMeta(this.sql, "keep_until", nowSeconds() + LIMITS.maxDescriptorSeconds);
  }
  async alarm() {
    this.closeIfDue();
    const until = metaNumber(this.sql, "keep_until", 0);
    if (until > 0 && until + LIMITS.skewSeconds <= nowSeconds()) {
      await this.ctx.storage.deleteAll();
      await this.store.emptied();
      this.sql.exec(SCHEMA3);
      return;
    }
    await this.schedule();
  }
  async auth(cap, claim) {
    const h = await capHash(cap);
    const owner = metaString(this.sql, "owner");
    if (owner === void 0) {
      if (!claim) throw new HomeError("unauthorized");
      setMeta(this.sql, "owner", h);
      return;
    }
    if (owner !== h) throw new HomeError("unauthorized");
  }
  put(cap, req, maker = "") {
    return reply(async () => {
      const fp = await fingerprint(req.body, new TextEncoder().encode(String(req.expiresAt)));
      const rid = await fingerprint(req.requestId);
      const prior = one(this.sql, "SELECT fp FROM ops WHERE request_id = ?", rid);
      this.closeIfDue();
      await this.auth(cap, true);
      if (metaNumber(this.sql, "revoked") === 1) throw new HomeError("revoked");
      noteMaker(this.sql, maker);
      if (prior) {
        if (prior.fp !== fp) throw new HomeError("invalid_request", { hint: "request_id reused with different operation" });
        return new Uint8Array(0);
      }
      const now = nowSeconds();
      if (req.body.length > LIMITS.maxDescriptorBytes) throw new HomeError("payload_too_large");
      if (req.expiresAt + LIMITS.skewSeconds < now) throw new HomeError("expired");
      const expiresAt = Math.min(req.expiresAt, now + LIMITS.maxDescriptorSeconds);
      setMeta(this.sql, "body", req.body);
      setMeta(this.sql, "expires_at", expiresAt);
      setMeta(this.sql, "keep_until", expiresAt);
      run(this.sql, "DELETE FROM ops WHERE expires_at < ?", now);
      run(this.sql, "INSERT INTO ops (request_id, fp, expires_at) VALUES (?, ?, ?)", rid, fp, now + LIMITS.idempotencySeconds);
      await this.schedule();
      return new Uint8Array(0);
    });
  }
  /** Public read. Missing, expired and revoked are all `not_found`, so a reader learns nothing about a revoked invite. */
  get() {
    return reply(() => {
      this.closeIfDue();
      const now = nowSeconds();
      const t = takeToken(metaNumber(this.sql, "read_tokens", LIMITS.descriptorReadBurst), metaNumber(this.sql, "read_at", now), now, LIMITS.descriptorReadBurst, 1 / LIMITS.descriptorReadRefillSeconds);
      setMeta(this.sql, "read_tokens", t.tokens);
      setMeta(this.sql, "read_at", now);
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      const body2 = one(this.sql, "SELECT v FROM meta WHERE k = 'body'")?.v;
      const expiresAt = metaNumber(this.sql, "expires_at");
      if (!body2 || metaNumber(this.sql, "revoked") === 1 || expiresAt + LIMITS.skewSeconds < now) throw new HomeError("not_found");
      return Promise.resolve(encodeDescriptorGet({ body: new Uint8Array(body2), expiresAt }));
    });
  }
  revoke(cap, maker = "") {
    return reply(async () => {
      await this.auth(cap, true);
      noteMaker(this.sql, maker);
      this.tombstone();
      await this.schedule();
      return new Uint8Array(0);
    });
  }
};

// src/intro.ts
import { DurableObject as DurableObject7 } from "cloudflare:workers";

// src/mailbox.ts
var MAILBOX_SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
CREATE TABLE IF NOT EXISTS items (seq INTEGER PRIMARY KEY, id BLOB NOT NULL, bytes BLOB NOT NULL, len INTEGER NOT NULL, fp TEXT NOT NULL, expires_at INTEGER NOT NULL, cap_hash TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS items_id ON items (id);
CREATE TABLE IF NOT EXISTS seen (fp TEXT PRIMARY KEY, tuple_key TEXT, item_id BLOB NOT NULL, seq INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS seen_tuple ON seen (tuple_key) WHERE tuple_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS ops (request_id TEXT PRIMARY KEY, fp TEXT NOT NULL, result BLOB NOT NULL, expires_at INTEGER NOT NULL);
`;
function usage(sql) {
  const r = one(sql, "SELECT COUNT(*) AS n, SUM(len) AS b FROM items");
  return { items: r?.n ?? 0, bytes: r?.b ?? 0 };
}
__name(usage, "usage");
function purgeExpired(sql, now) {
  run(sql, "DELETE FROM items WHERE expires_at + ? < ?", LIMITS.skewSeconds, now);
  run(sql, "DELETE FROM seen WHERE expires_at + ? < ?", LIMITS.skewSeconds, now);
  run(sql, "DELETE FROM ops WHERE expires_at < ?", now);
}
__name(purgeExpired, "purgeExpired");
function nextExpiry(sql) {
  const r = one(sql, `SELECT MIN(t) AS t FROM (
    SELECT MIN(expires_at) + ${String(LIMITS.skewSeconds)} AS t FROM items UNION ALL SELECT MIN(expires_at) + ${String(LIMITS.skewSeconds)} FROM seen UNION ALL SELECT MIN(expires_at) FROM ops)`);
  return r?.t ?? void 0;
}
__name(nextExpiry, "nextExpiry");
function enqueue(sql, input) {
  const prior = one(sql, "SELECT item_id, seq FROM seen WHERE fp = ?", input.fp);
  if (prior) return { id: new Uint8Array(prior.item_id), seq: prior.seq, duplicate: true };
  if (input.tupleKey !== void 0 && one(sql, "SELECT 1 AS x FROM seen WHERE tuple_key = ?", input.tupleKey)) throw new HomeError("invalid_request", { hint: "replayed delivery id" });
  const u = usage(sql);
  if (u.items >= (input.maxItems ?? LIMITS.maxQueueItems)) throw new HomeError("quota", { detail: quotaDetail(1, input.hard) });
  if (u.bytes + input.bytes.length > (input.maxBytes ?? LIMITS.maxQueueBytes)) throw new HomeError("quota", { detail: quotaDetail(2, input.hard) });
  const seq = metaNumber(sql, "next_seq", 1);
  const id = new Uint8Array(16);
  crypto.getRandomValues(id);
  setMeta(sql, "next_seq", seq + 1);
  run(sql, "INSERT INTO items (seq, id, bytes, len, fp, expires_at, cap_hash) VALUES (?, ?, ?, ?, ?, ?, ?)", seq, id, input.bytes, input.bytes.length, input.fp, input.expiresAt, input.capHash ?? null);
  run(sql, "INSERT INTO seen (fp, tuple_key, item_id, seq, expires_at) VALUES (?, ?, ?, ?, ?)", input.fp, input.tupleKey ?? null, id, seq, input.expiresAt);
  run(sql, "DELETE FROM seen WHERE seq <= ?", seq - LIMITS.maxReplayRows);
  return { id, seq, duplicate: false };
}
__name(enqueue, "enqueue");
function page(sql, after, now) {
  const rows = all(
    sql,
    "SELECT seq, id, bytes, expires_at, len FROM items WHERE seq > ? AND expires_at + ? >= ? ORDER BY seq LIMIT ?",
    after,
    LIMITS.skewSeconds,
    now,
    LIMITS.drainPageItems + 1
  );
  const items = [];
  let bytes = 0;
  let more = false;
  for (const r of rows) {
    if (items.length >= LIMITS.drainPageItems || items.length > 0 && bytes + r.len > LIMITS.drainPageBytes) {
      more = true;
      break;
    }
    bytes += r.len;
    items.push({ seq: r.seq, id: new Uint8Array(r.id), bytes: new Uint8Array(r.bytes), expires_at: r.expires_at });
  }
  return { items, more };
}
__name(page, "page");
function ack(sql, ids) {
  let known = 0;
  for (const id of ids) {
    const had = one(sql, "SELECT 1 AS x FROM items WHERE id = ?", id) !== void 0;
    if (had) run(sql, "DELETE FROM items WHERE id = ?", id);
    if (had || one(sql, "SELECT 1 AS x FROM seen WHERE item_id = ?", id) !== void 0) known += 1;
  }
  return known;
}
__name(ack, "ack");
var cursorOf = /* @__PURE__ */ __name((seq) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(seq));
  return b;
}, "cursorOf");

// src/intro.ts
var SCHEMA4 = `${MAILBOX_SCHEMA}
CREATE TABLE IF NOT EXISTS tickets (id BLOB PRIMARY KEY, expires_at INTEGER NOT NULL, max_uses INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, payload_limit INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS uses (ticket_id BLOB NOT NULL, fp TEXT NOT NULL, PRIMARY KEY (ticket_id, fp));
`;
var IntroGate = class extends DurableObject7 {
  static {
    __name(this, "IntroGate");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA4);
  }
  get hard() {
    return this.env.OM_HARD_FREE_TIER === "1";
  }
  async schedule() {
    const t = nextExpiry(this.sql);
    const tickets = one(this.sql, "SELECT MIN(expires_at) AS t FROM tickets")?.t ?? void 0;
    const soonest = [t, tickets, closesAt(this.sql)].filter((x) => x !== void 0);
    if (soonest.length === 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.store.setAlarm(Math.max(Date.now() + 1e3, Math.min(...soonest) * 1e3 + 1e3));
  }
  async alarm() {
    const now = nowSeconds();
    if (closed(this.sql)) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      await this.store.emptied();
      this.sql.exec(SCHEMA4);
      return;
    }
    purgeExpired(this.sql, now);
    run(this.sql, "DELETE FROM uses WHERE ticket_id IN (SELECT id FROM tickets WHERE expires_at + ? < ?)", LIMITS.skewSeconds, now);
    run(this.sql, "DELETE FROM tickets WHERE expires_at + ? < ?", LIMITS.skewSeconds, now);
    await this.schedule();
  }
  /** The guest who made this service has left (guests.ts): it works for the 30-day floor, then closes and keeps nothing (R-266). */
  async guestEnded(endedAt, guestId) {
    if (noteEnding(this.sql, endedAt, guestId)) await this.schedule();
  }
  /** Recipient authority over this service: first use claims it, every later use must present the same capability. */
  async serviceAuth(cap, claim) {
    const h = await capHash(cap);
    const owner = metaString(this.sql, "owner");
    if (owner === void 0) {
      if (!claim) throw new HomeError("unauthorized");
      setMeta(this.sql, "owner", h);
      return;
    }
    if (owner !== h) throw new HomeError("unauthorized");
  }
  issueTickets(cap, req, maker = "") {
    return reply(async () => {
      let params;
      try {
        params = decodeTicketParams(req.params);
      } catch {
        throw new HomeError("invalid_request");
      }
      const count2 = req.count ?? 1;
      if (count2 < 1 || count2 > 16) throw new HomeError("invalid_request");
      if (params.ttlSeconds < 1 || params.ttlSeconds > LIMITS.maxTicketSeconds || params.maxUses < 1 || params.maxUses > LIMITS.maxTicketUses || params.payloadLimitBytes < 1 || params.payloadLimitBytes > LIMITS.maxTicketPayload) throw new HomeError("policy_denied");
      if (closed(this.sql)) throw new HomeError("revoked");
      await this.serviceAuth(cap, true);
      noteMaker(this.sql, maker);
      const prefix = cap.slice(0, 8);
      const now = nowSeconds();
      const active = one(this.sql, "SELECT COUNT(*) AS n FROM tickets WHERE revoked = 0 AND expires_at + ? >= ?", LIMITS.skewSeconds, now)?.n ?? 0;
      const out = [];
      const binding = (await sha256(prefix)).slice(0, 16);
      if (params.ticketId && (count2 !== 1 || !params.ticketId.subarray(0, 8).every((b, i) => b === prefix[i]))) throw new HomeError("invalid_request");
      for (let i = 0; i < count2; i++) {
        const idTail = (await sha256(prefix, req.requestId, new Uint8Array([i]))).slice(0, 8);
        const id = params.ticketId ?? concat(prefix, idTail);
        const row = one(this.sql, "SELECT expires_at, max_uses, payload_limit FROM tickets WHERE id = ?", id);
        if (row && params.ticketId && (row.max_uses !== params.maxUses || row.payload_limit !== params.payloadLimitBytes)) throw new HomeError("invalid_request");
        if (!row) {
          if (active + out.length >= LIMITS.maxTicketsPerService) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
          run(this.sql, "INSERT INTO tickets (id, expires_at, max_uses, payload_limit) VALUES (?, ?, ?, ?)", id, now + params.ttlSeconds, params.maxUses, params.payloadLimitBytes);
        }
        out.push({
          ticketId: id,
          serviceBinding: binding,
          expiresAt: row?.expires_at ?? now + params.ttlSeconds,
          maxUses: row?.max_uses ?? params.maxUses,
          payloadLimitBytes: row?.payload_limit ?? params.payloadLimitBytes,
          nonce: (await sha256(id, new Uint8Array([1]))).slice(0, 16),
          ...params.allowAttachments === void 0 ? {} : { allowAttachments: params.allowAttachments },
          ...params.allowCalls === void 0 ? {} : { allowCalls: params.allowCalls }
        });
      }
      await this.schedule();
      return encodeTicketList(out);
    });
  }
  /** Revoke one ticket (idempotent). */
  revokeTicket(cap, ticketId) {
    return reply(async () => {
      await this.serviceAuth(cap, false);
      run(this.sql, "UPDATE tickets SET revoked = 1 WHERE id = ?", ticketId);
      return new Uint8Array(0);
    });
  }
  /** `POST /v1/intro/requests`: no credential beyond the ticket inside the MessageRequest. */
  submit(request) {
    return reply(async () => {
      const now = nowSeconds();
      const mr = (() => {
        try {
          return parseDeposit(request);
        } catch {
          return void 0;
        }
      })();
      if (mr?.kind !== "message_request") throw new HomeError("invalid_request");
      if (closed(this.sql)) throw new HomeError("admission_denied");
      const ticket = one(
        this.sql,
        "SELECT expires_at, max_uses, used, payload_limit, revoked FROM tickets WHERE id = ?",
        mr.ticketId
      );
      if (!ticket || ticket.revoked) throw new HomeError("admission_denied");
      if (ticket.expires_at + LIMITS.skewSeconds < now) throw new HomeError("expired");
      const t = takeToken(metaNumber(this.sql, "tokens", LIMITS.submitBurst), metaNumber(this.sql, "tokens_at", now), now, LIMITS.submitBurst, LIMITS.submitRefillPerSecond);
      setMeta(this.sql, "tokens", t.tokens);
      setMeta(this.sql, "tokens_at", now);
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      if (request.length > ticket.payload_limit + 1024) throw new HomeError("payload_too_large");
      const fp = await fingerprint(request);
      const retry = one(this.sql, "SELECT 1 AS x FROM uses WHERE ticket_id = ? AND fp = ?", mr.ticketId, fp) !== void 0;
      if (!retry && ticket.used >= ticket.max_uses) throw new HomeError("spent_token");
      purgeExpired(this.sql, now);
      const pending = one(this.sql, "SELECT COUNT(*) AS n FROM items")?.n ?? 0;
      if (!retry && pending >= LIMITS.maxPendingRequests) throw new HomeError("quota", { detail: quotaDetail(1, this.hard) });
      const q = enqueue(this.sql, { bytes: request, fp, tupleKey: void 0, expiresAt: Math.min(ticket.expires_at, now + LIMITS.maxRetentionSeconds), capHash: void 0, hard: this.hard, maxItems: limitsOf(this.env).maxQueueItems, maxBytes: limitsOf(this.env).maxQueueBytes });
      if (!retry) {
        run(this.sql, "INSERT INTO uses (ticket_id, fp) VALUES (?, ?)", mr.ticketId, fp);
        run(this.sql, "UPDATE tickets SET used = used + 1 WHERE id = ?", mr.ticketId);
      }
      await this.schedule();
      return encodeDepositReceipt({ itemId: q.id, seq: q.seq });
    });
  }
  /** Drain accepted requests with sequence greater than `after`; items at or below `after` are acknowledged and deleted. */
  drain(req) {
    return reply(async () => {
      if (closed(this.sql)) throw new HomeError("revoked");
      await this.serviceAuth(req.cap, false);
      const after = req.after ?? 0;
      run(this.sql, "DELETE FROM items WHERE seq <= ?", after);
      const p = page(this.sql, after, nowSeconds());
      const last = p.items.at(-1);
      await this.schedule();
      return encodeDrainResponse({ items: p.items.map((i) => ({ id: i.id, bytes: i.bytes, seq: i.seq })), ...p.more && last ? { next: cursorOf(last.seq) } : {} });
    });
  }
};

// src/keys.ts
import { DurableObject as DurableObject8 } from "cloudflare:workers";
var SCHEMA5 = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
CREATE TABLE IF NOT EXISTS prekeys (id INTEGER PRIMARY KEY AUTOINCREMENT, kind INTEGER NOT NULL, item BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS ops (request_id TEXT PRIMARY KEY, fp TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS fetch_caps (h TEXT PRIMARY KEY, tokens REAL NOT NULL, tokens_at INTEGER NOT NULL);
`;
var KeyPool = class extends DurableObject8 {
  static {
    __name(this, "KeyPool");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.init();
  }
  init() {
    this.sql.exec(SCHEMA5);
    if (!all(this.sql, "SELECT name FROM pragma_table_info('prekeys')").some((c) => c.name === "gen")) {
      this.sql.exec("ALTER TABLE prekeys ADD COLUMN gen INTEGER NOT NULL DEFAULT 0");
    }
  }
  get hard() {
    return this.env.OM_HARD_FREE_TIER === "1";
  }
  notClosed() {
    if (closed(this.sql)) throw new HomeError("revoked");
  }
  /** The guest who made this pool has left (guests.ts): it keeps working for the 30-day floor, then closes (R-266). */
  async guestEnded(endedAt, guestId) {
    if (noteEnding(this.sql, endedAt, guestId)) await this.store.setAlarm(Math.max(Date.now() + 1e3, (closesAt(this.sql) ?? 0) * 1e3 + 1e3));
  }
  /** Closing drops everything but the closing time; that tombstone is swept after the retry horizon, like a retired queue's. */
  async alarm() {
    const at = closesAt(this.sql);
    if (at === void 0) return;
    const sweep = at + LIMITS.idempotencySeconds;
    if (nowSeconds() >= sweep) {
      await this.ctx.storage.deleteAll();
      await this.store.emptied();
      this.init();
      return;
    }
    if (closed(this.sql)) {
      run(this.sql, "DELETE FROM prekeys");
      run(this.sql, "DELETE FROM fetch_caps");
      run(this.sql, "DELETE FROM ops");
      run(this.sql, "DELETE FROM meta WHERE k <> 'closes_at'");
    }
    await this.store.setAlarm((closed(this.sql) ? sweep : at) * 1e3 + 1e3);
  }
  /** key_publish_cap: the first publish for a DeviceID claims it; every later publish/revoke must present the same capability. */
  async publishAuth(cap, claim) {
    const h = await capHash(cap);
    const owner = metaString(this.sql, "owner");
    if (owner === void 0) {
      if (!claim) throw new HomeError("unauthorized");
      setMeta(this.sql, "owner", h);
      return;
    }
    if (owner !== h) throw new HomeError("unauthorized");
  }
  publish(cap, deviceId, req, maker = "") {
    return reply(async () => {
      const fp = await fingerprint(req.bundle, ...req.opks, ...req.pqopks);
      const rid = await fingerprint(req.requestId);
      const prior = one(this.sql, "SELECT fp FROM ops WHERE request_id = ?", rid);
      this.notClosed();
      await this.publishAuth(cap, true);
      noteMaker(this.sql, maker);
      if (prior) {
        if (prior.fp !== fp) throw new HomeError("invalid_request", { hint: "request_id reused with different operation" });
        return new Uint8Array(0);
      }
      const facts = readBundleFacts(req.bundle);
      const now = nowSeconds();
      let dropBelow = 0;
      if (facts) {
        if (facts.deviceId.length !== deviceId.length || facts.deviceId.some((b, i) => b !== deviceId[i])) throw new HomeError("invalid_request", { hint: "bundle is for another device" });
        if (facts.expiresAt + LIMITS.skewSeconds < now) throw new HomeError("expired");
        if (facts.generation < metaNumber(this.sql, "highest_generation")) throw new HomeError("stale_generation");
        if (facts.generation > metaNumber(this.sql, "highest_generation")) dropBelow = facts.generation;
        setMeta(this.sql, "highest_generation", facts.generation);
        setMeta(this.sql, "bundle_generation", facts.generation);
      }
      if (dropBelow > 0) run(this.sql, "DELETE FROM prekeys WHERE gen < ?", dropBelow);
      const gen = facts?.generation ?? 0;
      const ec = one(this.sql, "SELECT COUNT(*) AS n FROM prekeys WHERE kind = 1")?.n ?? 0;
      const pq = one(this.sql, "SELECT COUNT(*) AS n FROM prekeys WHERE kind = 2")?.n ?? 0;
      if (ec + req.opks.length > LIMITS.maxOneTimePerKind || pq + req.pqopks.length > LIMITS.maxOneTimePerKind) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
      setMeta(this.sql, "bundle", req.bundle);
      for (const k of req.opks) run(this.sql, "INSERT INTO prekeys (kind, item, gen) VALUES (1, ?, ?)", k, gen);
      for (const k of req.pqopks) run(this.sql, "INSERT INTO prekeys (kind, item, gen) VALUES (2, ?, ?)", k, gen);
      run(this.sql, "DELETE FROM ops WHERE expires_at < ?", now);
      run(this.sql, "INSERT INTO ops (request_id, fp, expires_at) VALUES (?, ?, ?)", rid, fp, now + LIMITS.idempotencySeconds);
      return new Uint8Array(0);
    });
  }
  /**
   * `PUT /v1/keys/bundles/{device}/fetch-caps` (feature om.keys.relationship-caps.v1): the owner (holder of the device's
   * key_publish_cap) grants fetch capabilities, one per accepted relationship. Only hashes are kept. A retry grants the
   * same capability again, which changes nothing.
   */
  grantFetch(cap, caps) {
    return reply(async () => {
      this.notClosed();
      await this.publishAuth(cap, false);
      const now = nowSeconds();
      const have = one(this.sql, "SELECT COUNT(*) AS n FROM fetch_caps")?.n ?? 0;
      for (const c of caps) {
        const h = await capHash(c);
        if (one(this.sql, "SELECT 1 AS x FROM fetch_caps WHERE h = ?", h)) continue;
        if (have + 1 > LIMITS.maxFetchCapabilities) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
        run(this.sql, "INSERT INTO fetch_caps (h, tokens, tokens_at) VALUES (?, ?, ?)", h, LIMITS.fetchBurst, now);
      }
      return new Uint8Array(0);
    });
  }
  /**
   * Returns `[bundle, one-time item?, pq one-time item?]` to the holder of a relationship fetch capability the owner
   * granted (ASYNC_KEY_MATERIAL 2.1); anyone else gets `unauthorized`. Consumption is throttled per capability and per
   * device, so one capability cannot drain the pool faster than it refills; a throttled fetch gets the signed bundle
   * without one-time items, which is the specified degraded (not weaker) handshake.
   */
  fetchItems(cap) {
    return reply(async () => {
      this.notClosed();
      const h = await capHash(cap);
      const granted = one(this.sql, "SELECT tokens, tokens_at FROM fetch_caps WHERE h = ?", h);
      if (!granted) throw new HomeError("unauthorized");
      const bundle = getBundle(this.sql);
      if (!bundle) throw new HomeError("not_found");
      const now = nowSeconds();
      const items = [bundle];
      const refill = 1 / LIMITS.fetchRefillSeconds;
      const device = takeToken(metaNumber(this.sql, "tokens", LIMITS.fetchBurst), metaNumber(this.sql, "tokens_at", now), now, LIMITS.fetchBurst, refill);
      const held2 = takeToken(granted.tokens, granted.tokens_at, now, LIMITS.fetchBurst, refill);
      if (device.allowed && held2.allowed) {
        for (const kind2 of [1, 2]) {
          const row = one(this.sql, "SELECT id, item FROM prekeys WHERE kind = ? ORDER BY id LIMIT 1", kind2);
          if (!row) continue;
          run(this.sql, "DELETE FROM prekeys WHERE id = ?", row.id);
          items.push(new Uint8Array(row.item));
        }
        setMeta(this.sql, "tokens", device.tokens);
        setMeta(this.sql, "tokens_at", now);
        run(this.sql, "UPDATE fetch_caps SET tokens = ?, tokens_at = ? WHERE h = ?", held2.tokens, now, h);
      }
      return encodeKeyFetchResponse({ items });
    });
  }
  /** Best-effort cleanup after rotation or compromise: idempotent, and never evidence that an older generation is safe (PC-K06). */
  revokeGeneration(cap, generation) {
    return reply(async () => {
      this.notClosed();
      await this.publishAuth(cap, false);
      if (metaNumber(this.sql, "bundle_generation", -1) === generation) {
        run(this.sql, "DELETE FROM meta WHERE k = 'bundle'");
        run(this.sql, "DELETE FROM prekeys");
      }
      return new Uint8Array(0);
    });
  }
  inventory() {
    const rows = all(this.sql, "SELECT kind, COUNT(*) AS n FROM prekeys GROUP BY kind");
    return { ec: rows.find((r) => r.kind === 1)?.n ?? 0, pq: rows.find((r) => r.kind === 2)?.n ?? 0 };
  }
};
function getBundle(sql) {
  const r = one(sql, "SELECT v FROM meta WHERE k = 'bundle'");
  return r?.v ? new Uint8Array(r.v) : void 0;
}
__name(getBundle, "getBundle");

// src/queue.ts
import { DurableObject as DurableObject9 } from "cloudflare:workers";

// src/rules.ts
function depositCapStatus(cap, queue, now) {
  if (cap.revoked) return "revoked";
  if (cap.expiresAt !== null && cap.expiresAt + LIMITS.skewSeconds < now) return "expired";
  if (cap.generation < queue.current && queue.overlapUntil + LIMITS.skewSeconds < now) return "expired";
  return "ok";
}
__name(depositCapStatus, "depositCapStatus");
function receiveStatus(presented2, current, previous, overlapUntil, now) {
  if (current !== void 0 && presented2 === current) return "current";
  if (previous !== void 0 && presented2 === previous) return overlapUntil + LIMITS.skewSeconds >= now ? "previous_in_overlap" : "previous_expired";
  return "unknown";
}
__name(receiveStatus, "receiveStatus");
function sealedExpiry(expiresAt, now) {
  if (expiresAt + LIMITS.skewSeconds < now) return { ok: false, error: "expired" };
  if (expiresAt > now + LIMITS.maxRetentionSeconds + LIMITS.skewSeconds) return { ok: false, error: "invalid_request" };
  return { ok: true, retainUntil: Math.min(expiresAt, now + LIMITS.maxRetentionSeconds) };
}
__name(sealedExpiry, "sealedExpiry");

// src/queue.ts
var SCHEMA6 = `${MAILBOX_SCHEMA}
CREATE TABLE IF NOT EXISTS dcaps (hash TEXT PRIMARY KEY, id BLOB NOT NULL, generation INTEGER NOT NULL, expires_at INTEGER, revoked INTEGER NOT NULL DEFAULT 0, max_items INTEGER, tokens REAL NOT NULL, tokens_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS dcaps_id ON dcaps (id);
`;
var MAX_GRANT_SECONDS = LIMITS.maxRetentionSeconds * 4;
var IDLE_SECONDS = Math.max(400 * DAY, MAX_GRANT_SECONDS + 14 * DAY);
var PRESENCE_LIVE_MS = 1e5;
var PRESENCE_STEP = 300;
var PRESENCE_KEEP = 30 * DAY;
var MailboxQueue = class extends DurableObject9 {
  static {
    __name(this, "MailboxQueue");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA6);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(WAKE_PING, WAKE_PONG));
  }
  /** A queue a hosted guest made (ADR-0354) keeps the guest's small limits for its whole life. */
  get guest() {
    return metaNumber(this.sql, "guest", 0) === 1;
  }
  get hard() {
    return this.env.OM_HARD_FREE_TIER === "1";
  }
  exists() {
    return metaString(this.sql, "receive") !== void 0;
  }
  /** A retired queue answers `revoked` to everything routed to its address until its tombstone is swept (ADR-0229 section 3). */
  retired() {
    return metaNumber(this.sql, "retired_day", -1) >= 0;
  }
  notRetired() {
    if (this.retired()) throw new HomeError("revoked");
  }
  /** Records that the queue was used today (day granularity, written at most once a day) so the idle sweep can tell. */
  touch() {
    const day = Math.floor(nowSeconds() / DAY);
    if (metaNumber(this.sql, "active_day", -1) !== day) setMeta(this.sql, "active_day", day);
  }
  /** The moment an unused queue retires itself, from its last day of use. */
  idleAt() {
    const day = metaNumber(this.sql, "active_day", -1);
    if (day < 0 || !this.exists()) return void 0;
    return (day + 1) * DAY + Math.max(IDLE_SECONDS, metaNumber(this.sql, "grant_horizon", 0) + 14 * DAY);
  }
  /** A queue whose maker's place ended (a guest, or a removed device: ADR-0377) closes at the end of the 30-day floor (R-266); any other queue never closes this way. */
  closesAt() {
    const at = metaNumber(this.sql, "closes_at", -1);
    return at < 0 || !this.exists() ? void 0 : at;
  }
  /**
   * The guest registry says this guest's place ended at `endedAt` (removed, left, or the grant ran out). The queue keeps taking deposits and
   * serving drains until the 30-day floor is over, says so on every drain, and then retires (the typed closed answer, `revoked`). `moved`:
   * the guest finished setting up elsewhere, so deposits are answered `moved` and the sender uses the newer route the contact already sent it
   * (never a pointer from here: a Home's word is not a route). A queue made under a device admission (ADR-0377) ends the same way when the
   * device is removed, always as `moved`: it takes nothing more, at once. A queue made with the main secret is never closed this way.
   */
  async guestEnded(endedAt, moved, guestId) {
    if (this.retired() || !this.exists()) return;
    const maker = metaString(this.sql, "maker");
    if (maker === void 0 ? !this.guest : maker !== guestId) return;
    const known = metaNumber(this.sql, "ended_at", -1);
    const at = known < 0 ? endedAt : Math.min(known, endedAt);
    setMeta(this.sql, "ended_at", at);
    setMeta(this.sql, "closes_at", at + GUEST_LIMITS.closureFloorSeconds);
    if (moved) setMeta(this.sql, "moved", 1);
    await this.schedule();
  }
  /**
   * Retires the queue: everything it held goes (items, replay rows, receive and admin hashes, grants) and only a tombstone of
   * its address stays, with the day it was retired and the moment the tombstone may be swept: the later of the longest grant
   * lifetime ever issued on it and the retry horizon. `keep` is the idempotency row of the retire request, which lives that long.
   */
  retireNow(now, keep) {
    const horizon = Math.max(metaNumber(this.sql, "grant_horizon", 0), this.dcapHorizon(now), LIMITS.idempotencySeconds);
    run(this.sql, "DELETE FROM items");
    run(this.sql, "DELETE FROM seen");
    run(this.sql, "DELETE FROM ops");
    run(this.sql, "DELETE FROM dcaps");
    run(this.sql, "DELETE FROM meta");
    setMeta(this.sql, "retired_day", Math.floor(now / DAY));
    setMeta(this.sql, "tomb_until", now + horizon);
    if (keep) run(this.sql, "INSERT OR REPLACE INTO ops (request_id, fp, result, expires_at) VALUES (?, ?, ?, ?)", keep.rid, keep.fp, keep.result, now + horizon);
    this.closeWake(WAKE_CLOSE.unauthorized);
  }
  /** The longest remaining lifetime of any grant now held: a grant without its own expiry counts as the mint cap. */
  dcapHorizon(now) {
    const rows = this.sql.exec("SELECT expires_at FROM dcaps WHERE revoked = 0").toArray();
    return rows.reduce((m, r) => Math.max(m, r.expires_at === null ? MAX_GRANT_SECONDS : Math.max(0, r.expires_at - now)), 0);
  }
  /** Idempotency: the same request_id and the same operation fingerprint returns the stored outcome; a different one is invalid_request. */
  async replay(requestId, fp) {
    return this.replayById(await fingerprint(requestId), fp);
  }
  replayById(rid, fp) {
    const r = one(this.sql, "SELECT fp, result FROM ops WHERE request_id = ?", rid);
    if (!r) return void 0;
    if (r.fp !== fp) throw new HomeError("invalid_request", { hint: "request_id reused with different operation" });
    return new Uint8Array(r.result);
  }
  async remember(requestId, fp, result, ttl) {
    this.rememberById(await fingerprint(requestId), fp, result, ttl);
  }
  rememberById(rid, fp, result, ttl) {
    run(this.sql, "INSERT OR REPLACE INTO ops (request_id, fp, result, expires_at) VALUES (?, ?, ?, ?)", rid, fp, result, nowSeconds() + ttl);
    run(this.sql, "DELETE FROM ops WHERE rowid <= (SELECT MAX(rowid) FROM ops) - ?", LIMITS.maxReplayRows);
  }
  async schedule() {
    const due = this.retired() ? metaNumber(this.sql, "tomb_until") : [nextExpiry(this.sql), this.idleAt(), this.closesAt()].reduce((m, t) => t === void 0 ? m : m === void 0 ? t : Math.min(m, t), void 0);
    if (due === void 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.store.setAlarm(Math.max(Date.now() + 1e3, due * 1e3 + 1e3));
  }
  async alarm() {
    const now = nowSeconds();
    if (this.retired()) {
      if (now >= metaNumber(this.sql, "tomb_until")) {
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        await this.store.emptied();
      } else await this.schedule();
      return;
    }
    const idle = this.idleAt();
    const closes = this.closesAt();
    if (idle !== void 0 && now >= idle || closes !== void 0 && now >= closes) {
      this.ctx.storage.transactionSync(() => {
        this.retireNow(now);
      });
      await this.schedule();
      return;
    }
    purgeExpired(this.sql, nowSeconds());
    run(this.sql, "DELETE FROM dcaps WHERE expires_at IS NOT NULL AND expires_at + ? < ? AND revoked = 0", LIMITS.skewSeconds, nowSeconds());
    await this.schedule();
  }
  // ---------------------------------------------------------------------------------------------------- create
  create(req, guest = false, maker = "") {
    return reply(async () => {
      const fp = await fingerprint(req.receiveCap, req.depositCap, req.adminCap ?? new Uint8Array(0));
      const done = await this.replay(req.requestId, fp);
      if (done) return done;
      const [rh, dh, ah] = [await capHash(req.receiveCap), await capHash(req.depositCap), req.adminCap ? await capHash(req.adminCap) : void 0];
      this.notRetired();
      if (this.exists()) {
        const same = metaString(this.sql, "receive") === rh && one(this.sql, "SELECT 1 AS x FROM dcaps WHERE hash = ? AND generation = 0", dh) !== void 0 && (metaString(this.sql, "admin") ?? void 0) === ah;
        if (!same) throw new HomeError("unauthorized");
      } else {
        setMeta(this.sql, "receive", rh);
        setMeta(this.sql, "generation", 0);
        if (ah !== void 0) setMeta(this.sql, "admin", ah);
        if (guest) setMeta(this.sql, "guest", 1);
        if (maker !== "") setMeta(this.sql, "maker", maker);
        run(this.sql, "INSERT INTO dcaps (hash, id, generation, tokens, tokens_at) VALUES (?, ?, 0, ?, ?)", dh, randomBytes(16), LIMITS.depositBurst, nowSeconds());
      }
      this.touch();
      const out = new Uint8Array(0);
      await this.remember(req.requestId, fp, out, LIMITS.idempotencySeconds);
      await this.schedule();
      return out;
    });
  }
  /** Which guest made this queue, told to a holder of one of its deposit capabilities (ADR-0453); "" when no guest did. */
  async guestMaker(cap) {
    const hash = await capHash(cap);
    return this.guest && one(this.sql, "SELECT 1 AS x FROM dcaps WHERE hash = ?", hash) !== void 0 ? metaString(this.sql, "maker") ?? "" : "";
  }
  // ---------------------------------------------------------------------------------------------------- deposit
  /** `quiet`: an open app still hears of it, but nobody is woken for it (ADR-0387). */
  deposit(req, quiet = false) {
    return reply(async () => {
      const bytes = req.envelope;
      const [rid, fp, hash, wrapperFp] = await Promise.all([
        fingerprint(req.requestId),
        fingerprint(req.cap, bytes),
        capHash(req.cap),
        fingerprint(bytes)
      ]);
      let view;
      if (bytes.length <= LIMITS.maxDepositBytes) {
        try {
          view = parseDeposit(bytes);
        } catch {
        }
      }
      const tupleKey = view?.kind === "sealed" ? `${await fingerprint(view.deliveryKeyId)}:${await fingerprint(view.deliveryId)}` : void 0;
      const result = this.ctx.storage.transactionSync(() => {
        const done = this.replayById(rid, fp);
        if (done) return { out: done };
        this.notRetired();
        const now = nowSeconds();
        const full = /* @__PURE__ */ __name(() => new HomeError("quota", { detail: quotaDetail(1, this.hard) }), "full");
        const cap = one(this.sql, "SELECT * FROM dcaps WHERE hash = ?", hash);
        if (!this.exists() || !cap) throw full();
        const status = depositCapStatus({ revoked: cap.revoked === 1, expiresAt: cap.expires_at, generation: cap.generation }, { current: metaNumber(this.sql, "generation"), overlapUntil: metaNumber(this.sql, "overlap_until") }, now);
        if (status !== "ok") throw new HomeError(status);
        if (metaNumber(this.sql, "moved", 0) === 1) throw new HomeError("moved");
        if (bytes.length > (this.guest ? GUEST_LIMITS.maxDepositBytes : LIMITS.maxDepositBytes)) throw new HomeError("payload_too_large");
        if (view === void 0) throw new HomeError("invalid_request", { hint: "not a sealed delivery envelope or message request" });
        let expiresAt = now + LIMITS.defaultRetentionSeconds;
        if (view.kind === "sealed") {
          const e = sealedExpiry(view.expiresAt, now);
          if (!e.ok) throw new HomeError(e.error);
          expiresAt = e.retainUntil;
        }
        purgeExpired(this.sql, now);
        const known = one(this.sql, "SELECT 1 AS x FROM seen WHERE fp = ?", wrapperFp) !== void 0;
        if (!known) {
          if (cap.max_items !== null) {
            const n = one(this.sql, "SELECT COUNT(*) AS n FROM items WHERE cap_hash = ?", cap.hash)?.n ?? 0;
            if (n >= cap.max_items) throw full();
          }
          const t = takeToken(cap.tokens, cap.tokens_at, now, LIMITS.depositBurst, LIMITS.depositRefillPerSecond);
          if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
          run(this.sql, "UPDATE dcaps SET tokens = ?, tokens_at = ? WHERE hash = ?", t.tokens, now, cap.hash);
        }
        const limits = this.guest ? { ...limitsOf(this.env), maxQueueItems: GUEST_LIMITS.maxQueueItems, maxQueueBytes: GUEST_LIMITS.maxQueueBytes } : limitsOf(this.env);
        const q = enqueue(this.sql, { bytes, fp: wrapperFp, tupleKey, expiresAt, capHash: cap.hash, hard: this.hard, maxItems: limits.maxQueueItems, maxBytes: limits.maxQueueBytes });
        this.touch();
        const out = encodeDepositReceipt({ itemId: q.id, seq: q.seq });
        this.rememberById(rid, fp, out, LIMITS.idempotencySeconds);
        return { out, seq: q.duplicate ? void 0 : q.seq };
      });
      if ("seq" in result) {
        await this.schedule();
        if (result.seq !== void 0 && this.wake(result.seq) === 0 && !quiet) this.pushWake();
      }
      return result.out;
    });
  }
  // ---------------------------------------------------------------------------------------------------- receive side
  /** Current receive capability always; the previous one only during the rotation overlap. */
  async receiveAuth(cap, forAck) {
    const h = await capHash(cap);
    this.notRetired();
    if (!this.exists()) throw new HomeError("unauthorized");
    if (metaNumber(this.sql, "revoked") === 1) throw new HomeError("revoked");
    const s = receiveStatus(h, metaString(this.sql, "receive"), metaString(this.sql, "prev_receive"), metaNumber(this.sql, "overlap_until"), nowSeconds());
    if (s === "current" || s === "previous_in_overlap") {
      this.touch();
      return;
    }
    if (s === "previous_expired") throw new HomeError(forAck ? "stale_generation" : "revoked");
    throw new HomeError("unauthorized");
  }
  async drain(req) {
    const r = await this.drainPage(req);
    const closes = this.closesAt();
    return r.ok && closes !== void 0 ? { ...r, headers: { [MAILBOX_CLOSES_HEADER]: String(closes) } } : r;
  }
  drainPage(req) {
    return reply(async () => {
      await this.receiveAuth(req.cap, false);
      const now = nowSeconds();
      const p = page(this.sql, req.after ?? 0, now);
      const last = p.items.at(-1);
      return encodeDrainResponse({
        items: p.items.map((i) => ({ id: i.id, bytes: i.bytes, seq: i.seq })),
        ...p.more && last ? { next: cursorOf(last.seq) } : {}
      });
    });
  }
  ack(req) {
    return reply(async () => {
      const fp = await fingerprint(req.cap, ...req.itemIds);
      const done = await this.replay(req.requestId, fp);
      if (done) return done;
      await this.receiveAuth(req.cap, true);
      if (ack(this.sql, req.itemIds) === 0) throw new HomeError("not_found");
      const out = new Uint8Array(0);
      await this.remember(req.requestId, fp, out, LIMITS.idempotencySeconds);
      await this.schedule();
      return out;
    });
  }
  rotate(req) {
    return reply(async () => {
      const fp = await fingerprint(req.cap);
      const done = await this.replay(req.requestId, fp);
      if (done) return done;
      const h = await capHash(req.cap);
      this.notRetired();
      if (!this.exists() || metaString(this.sql, "receive") !== h) {
        if (this.exists() && metaString(this.sql, "prev_receive") === h) throw new HomeError("stale_generation");
        throw new HomeError(metaNumber(this.sql, "revoked") === 1 ? "revoked" : "unauthorized");
      }
      const prefix = req.cap.slice(0, 16);
      const gen = metaNumber(this.sql, "generation") + 1;
      const receiveCap = concat(prefix, randomBytes(32));
      const depositCap = concat(prefix, randomBytes(32));
      const overlapUntil = nowSeconds() + LIMITS.rotateOverlapSeconds;
      setMeta(this.sql, "prev_receive", h);
      setMeta(this.sql, "receive", await capHash(receiveCap));
      setMeta(this.sql, "generation", gen);
      setMeta(this.sql, "overlap_until", overlapUntil);
      run(this.sql, "INSERT INTO dcaps (hash, id, generation, tokens, tokens_at) VALUES (?, ?, ?, ?, ?)", await capHash(depositCap), randomBytes(16), gen, LIMITS.depositBurst, nowSeconds());
      this.closeWake(WAKE_CLOSE.superseded);
      const out = encodeRotateResponse({ receiveCap, depositCap, overlapUntil });
      await this.remember(req.requestId, fp, out, LIMITS.rotateResultSeconds);
      return out;
    });
  }
  // ---------------------------------------------------------------------------------------------------- wake (om.relay.wake.v1)
  //
  // A hibernatable WebSocket per connected client. The object sleeps between messages, so an idle queue costs nothing; a
  // deposit sends the awake sockets one small frame (the new sequence) and the client drains with the ordinary `drain`.
  // The frame carries no content. The only authority is the receive capability in the client's first frame.
  /** The Worker has already checked the upgrade and the routing label; this accepts the socket or refuses it with a typed answer. */
  fetch() {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= LIMITS.maxWakeSockets) {
      const stale = sockets.map((s) => ({ s, st: this.wakeState(s) })).filter((x) => !x.st.authed).sort((a, b) => a.st.at - b.st.at)[0];
      if (!stale) return fail2("rate_limited", { retryAfterSeconds: 30 });
      stale.s.close(WAKE_CLOSE.tooMany, "replaced");
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ authed: false, at: Date.now() });
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": WAKE_SUBPROTOCOL, "Cache-Control": "no-store" } });
  }
  wakeState(ws) {
    const a = ws.deserializeAttachment();
    return { authed: a?.authed === true, at: typeof a?.at === "number" ? a.at : 0, share: a?.share === true };
  }
  async webSocketMessage(ws, message) {
    const st = this.wakeState(ws);
    if (typeof message === "string" || message.byteLength > WAKE_FRAME_MAX || st.authed) {
      ws.close(WAKE_CLOSE.badFrame, "bad frame");
      return;
    }
    if (Date.now() > st.at + WAKE_AUTH_SECONDS * 1e3) {
      ws.close(WAKE_CLOSE.authTimeout, "too late");
      return;
    }
    let auth;
    try {
      auth = decodeWakeAuth(new Uint8Array(message));
    } catch (e) {
      if (e instanceof CborError) {
        ws.close(WAKE_CLOSE.badFrame, "bad frame");
        return;
      }
      throw e;
    }
    try {
      await this.receiveAuth(auth.cap, false);
    } catch (e) {
      if (e instanceof HomeError) {
        ws.close(WAKE_CLOSE.unauthorized, "unauthorized");
        return;
      }
      throw e;
    }
    this.sharePresence(auth.share === true);
    ws.serializeAttachment({ authed: true, at: st.at, share: auth.share === true });
    ws.send(encodeWakeEvent({ kind: "ready", seq: metaNumber(this.sql, "next_seq", 1) - 1 }));
  }
  webSocketClose(ws, code) {
    this.leftAt(ws);
    try {
      ws.close(code >= 1e3 && code < 5e3 && code !== 1005 && code !== 1006 ? code : 1e3, "bye");
    } catch {
    }
  }
  webSocketError(ws) {
    this.leftAt(ws);
    try {
      ws.close(1011, "error");
    } catch {
    }
  }
  // ---------------------------------------------------------------------------------------------------- presence (om.relay.presence.v1)
  /** The owner's latest word wins: a connection that does not share removes the mark and the stored time. */
  sharePresence(share) {
    if (share === (metaNumber(this.sql, "presence", 0) === 1)) return;
    if (share) setMeta(this.sql, "presence", 1);
    else run(this.sql, "DELETE FROM meta WHERE k IN ('presence', 'seen_at')");
  }
  /** When this socket was last heard from: its last ping, or its connect time. */
  heardAt(ws) {
    return this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? this.wakeState(ws).at;
  }
  noteSeen(ms) {
    const at = Math.floor(ms / 1e3 / PRESENCE_STEP) * PRESENCE_STEP;
    if (at > metaNumber(this.sql, "seen_at", 0)) setMeta(this.sql, "seen_at", at);
  }
  leftAt(ws) {
    if (this.wakeState(ws).share === true && metaNumber(this.sql, "presence", 0) === 1) this.noteSeen(this.heardAt(ws));
  }
  /**
   * What a holder of a deposit capability may learn, only while the owner shares. A capability that is not good, a queue that
   * does not exist and an owner who does not share all answer `none` (no oracle, PC-A02).
   */
  presence(req) {
    return reply(async () => {
      const hash = await capHash(req.cap);
      return encodePresenceResponse(this.presenceFor(hash));
    });
  }
  presenceFor(hash) {
    const none = { state: "none" };
    if (this.retired() || !this.exists() || metaNumber(this.sql, "presence", 0) !== 1 || metaNumber(this.sql, "moved", 0) === 1) return none;
    const now = nowSeconds();
    const cap = one(this.sql, "SELECT * FROM dcaps WHERE hash = ?", hash);
    if (!cap || depositCapStatus({ revoked: cap.revoked === 1, expiresAt: cap.expires_at, generation: cap.generation }, { current: metaNumber(this.sql, "generation"), overlapUntil: metaNumber(this.sql, "overlap_until") }, now) !== "ok") return none;
    const online = this.ctx.getWebSockets().some((ws) => this.wakeState(ws).share === true && Date.now() - this.heardAt(ws) < PRESENCE_LIVE_MS);
    if (online) return { state: "online" };
    const quiet = this.ctx.getWebSockets().filter((ws) => this.wakeState(ws).share === true).map((ws) => Math.floor(this.heardAt(ws) / 1e3 / PRESENCE_STEP) * PRESENCE_STEP);
    const at = Math.max(metaNumber(this.sql, "seen_at", 0), ...quiet);
    return at > 0 && now - at < PRESENCE_KEEP ? { state: "seen", at } : none;
  }
  /** Tells every authenticated socket that item `seq` arrived. A socket that cannot be written to is dropped; the client falls back to its slow poll. */
  wake(seq) {
    const frame = encodeWakeEvent({ kind: "wake", seq });
    let sent = 0;
    for (const ws of this.ctx.getWebSockets()) {
      if (!this.wakeState(ws).authed) continue;
      try {
        ws.send(frame);
        sent++;
      } catch {
        try {
          ws.close(1011, "error");
        } catch {
        }
      }
    }
    return sent;
  }
  /**
   * Nobody is listening on the wake channel, so an item that just arrived may be seen only if the owner's device is told (om.relay.push.v1, ADR-0210).
   * Only a queue whose owner registered a push address (`pushArm`) says anything; the call carries the routing label and nothing else, is not waited
   * for, and can never fail or slow the deposit.
   */
  pushWake() {
    const label = metaString(this.sql, "push_label");
    if (label === void 0 || !pushOn(this.env) || this.env.PUSH === void 0) return;
    const hub = this.env.PUSH.get(this.env.PUSH.idFromName("hub"));
    this.ctx.waitUntil(hub.notify(label).catch(() => void 0));
  }
  /** Receive-capability proof for a push registration; also remembers the routing label so a later deposit can name this mailbox to the hub. */
  pushArm(cap) {
    return reply(async () => {
      await this.receiveAuth(cap, false);
      setMeta(this.sql, "push_label", Array.from(cap.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join(""));
      return new Uint8Array(0);
    });
  }
  closeWake(code) {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(code, "superseded");
      } catch {
      }
    }
  }
  // ---------------------------------------------------------------------------------------------------- admin
  async adminAuth(cap) {
    this.notRetired();
    const admin = metaString(this.sql, "admin");
    if (!this.exists() || admin === void 0 || admin !== await capHash(cap)) throw new HomeError("unauthorized");
    this.touch();
  }
  /** True admin proof only; used to gate reads that are for the queue's owner (the usage read). */
  adminCheck(adminCap) {
    return reply(async () => {
      await this.adminAuth(adminCap);
      return new Uint8Array(0);
    });
  }
  mint(adminCap, req) {
    return reply(async () => {
      await this.adminAuth(adminCap);
      const cap = concat(adminCapPrefix(adminCap), randomBytes(32));
      const id = randomBytes(16);
      const [rid, fp, hash] = await Promise.all([
        fingerprint(req.requestId),
        fingerprint(req.label, new TextEncoder().encode(`${String(req.ttlSeconds)}:${String(req.maxItems)}`)),
        capHash(cap)
      ]);
      return this.ctx.storage.transactionSync(() => {
        const done = this.replayById(rid, fp);
        if (done) return done;
        const count2 = one(this.sql, "SELECT COUNT(*) AS n FROM dcaps WHERE revoked = 0")?.n ?? 0;
        const rows = one(this.sql, "SELECT COUNT(*) AS n FROM dcaps")?.n ?? 0;
        if (count2 >= (this.guest ? GUEST_LIMITS.maxDepositCapabilities : limitsOf(this.env).maxDepositCapabilities) || rows >= LIMITS.maxCapabilityRows) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
        const now = nowSeconds();
        const expiresAt = req.ttlSeconds === void 0 ? null : now + Math.min(req.ttlSeconds, LIMITS.maxRetentionSeconds * 4);
        run(
          this.sql,
          "INSERT INTO dcaps (hash, id, generation, expires_at, max_items, tokens, tokens_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
          hash,
          id,
          metaNumber(this.sql, "generation"),
          expiresAt,
          req.maxItems ?? null,
          LIMITS.depositBurst,
          now
        );
        setMeta(this.sql, "grant_horizon", Math.max(metaNumber(this.sql, "grant_horizon", 0), expiresAt === null ? MAX_GRANT_SECONDS : expiresAt - now));
        const rec = { id, cap, ...expiresAt === null ? {} : { expiresAt } };
        const out = encodeDepositCapabilityRecord(rec);
        this.rememberById(rid, fp, out, LIMITS.rotateResultSeconds);
        return out;
      });
    });
  }
  /**
   * Retires this queue (ADR-0229 section 3, om.relay.queue-retire.v1): authorized by the admin capability, idempotent under its
   * request_id (a repeat within the retry horizon returns the stored outcome, a different operation under the same id is
   * `invalid_request`), permanent. Afterwards every operation on the address answers `revoked` until the tombstone is swept.
   */
  retire(adminCap, req) {
    return reply(async () => {
      const [rid, fp] = await Promise.all([fingerprint(req.requestId), capHash(adminCap).then((h) => fingerprint(new TextEncoder().encode(`retire:${h}`)))]);
      const done = this.replayById(rid, fp);
      if (done) return done;
      await this.adminAuth(adminCap);
      const out = new Uint8Array(0);
      this.ctx.storage.transactionSync(() => {
        this.retireNow(nowSeconds(), { rid, fp, result: out });
      });
      await this.schedule();
      return out;
    });
  }
  revokeDepositCapability(adminCap, id) {
    return reply(async () => {
      await this.adminAuth(adminCap);
      run(this.sql, "UPDATE dcaps SET revoked = 1 WHERE id = ?", id);
      return new Uint8Array(0);
    });
  }
};
var adminCapPrefix = /* @__PURE__ */ __name((cap) => cap.slice(0, 16), "adminCapPrefix");

// src/publications.ts
import { DurableObject as DurableObject10 } from "cloudflare:workers";
var SCHEMA7 = `
CREATE TABLE IF NOT EXISTS publications (id BLOB PRIMARY KEY, owner_hash TEXT NOT NULL, len INTEGER NOT NULL, deleted INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pages (id BLOB NOT NULL, log TEXT NOT NULL, page INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (id, log, page));
CREATE TABLE IF NOT EXISTS log_claims (id BLOB NOT NULL, log TEXT NOT NULL, owner_hash TEXT NOT NULL, PRIMARY KEY (id, log));
CREATE TABLE IF NOT EXISTS followers (id BLOB NOT NULL, follower BLOB NOT NULL, sealed BLOB NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY (id, follower));
`;
var FOLLOWER_SECONDS = 45 * 24 * 3600;
var startsWith = /* @__PURE__ */ __name((long, short) => long.length >= short.length && equalBytes(long.subarray(0, short.length), short), "startsWith");
var PublicationMirror = class extends DurableObject10 {
  static {
    __name(this, "PublicationMirror");
  }
  sql;
  /** Read buckets by publication, in memory only: a read writes no row, and an evicted object starts full again. */
  reads = /* @__PURE__ */ new Map();
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = metered(ctx, env).sql;
    this.sql.exec(SCHEMA7);
  }
  writes = /* @__PURE__ */ new Map();
  publication(id) {
    return one(this.sql, "SELECT owner_hash, len, deleted FROM publications WHERE id = ?", id);
  }
  page(id, log, page2) {
    const row = one(this.sql, "SELECT bytes FROM pages WHERE id = ? AND log = ? AND page = ?", id, log, page2);
    return row === void 0 ? void 0 : new Uint8Array(row.bytes);
  }
  /**
   * Writes one page. The same bytes again, or a leading part of what is stored, succeed and change nothing (a retry). The last page of a
   * log may grow; a new page must be the next one. Anything else is `stale_generation`. The value is the stored page's SHA-256.
   */
  put(id, log, page2, cap, bytes) {
    return reply(async () => {
      const owner = await capHash(cap);
      const pub = this.publication(id);
      if (pub?.deleted === 1) throw new HomeError("revoked");
      const claim = this.logClaim(id, log) ?? (this.page(id, log, 0) === void 0 ? void 0 : pub?.owner_hash);
      if (claim !== void 0 ? claim !== owner : log === "control" && pub !== void 0 && pub.owner_hash !== owner) throw new HomeError("unauthorized");
      const stored = this.page(id, log, page2);
      if (stored !== void 0 && startsWith(stored, bytes)) return sha256(stored);
      const last = one(this.sql, "SELECT MAX(page) AS p FROM pages WHERE id = ? AND log = ?", id, log)?.p ?? -1;
      if (stored === void 0 ? page2 !== last + 1 : page2 !== last || !startsWith(bytes, stored)) throw new HomeError("stale_generation");
      if (pub === void 0 && all(this.sql, "SELECT 1 FROM publications WHERE deleted = 0").length >= LIMITS.maxPublications) throw new HomeError("quota", { detail: quotaDetail(4, this.env.OM_HARD_FREE_TIER === "1") });
      const len = (pub?.len ?? 0) + bytes.length - (stored?.length ?? 0);
      if (len > LIMITS.maxPublicationBytes) throw new HomeError("quota", { detail: quotaDetail(4, this.env.OM_HARD_FREE_TIER === "1") });
      this.ctx.storage.transactionSync(() => {
        run(this.sql, "INSERT INTO publications (id, owner_hash, len, deleted) VALUES (?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET len = excluded.len", id, owner, len);
        run(this.sql, "INSERT OR REPLACE INTO pages (id, log, page, bytes) VALUES (?, ?, ?, ?)", id, log, page2, bytes);
        run(this.sql, "INSERT OR IGNORE INTO log_claims (id, log, owner_hash) VALUES (?, ?, ?)", id, log, owner);
      });
      return sha256(bytes);
    });
  }
  logClaim(id, log) {
    return one(this.sql, "SELECT owner_hash FROM log_claims WHERE id = ? AND log = ?", id, log)?.owner_hash;
  }
  /** Public read. An absent and a deleted publication are both `not_found`. */
  get(id, log, page2) {
    return reply(() => {
      const bytes = this.page(id, log, page2);
      const key = toBase64Url(id);
      if (bytes === void 0 && this.publication(id)?.deleted !== 0) throw new HomeError("not_found");
      const now = nowSeconds();
      const bucket = this.reads.get(key) ?? { tokens: LIMITS.publicationReadBurst, at: now };
      const t = takeToken(bucket.tokens, bucket.at, now, LIMITS.publicationReadBurst, LIMITS.publicationReadRefillPerSecond);
      this.reads.set(key, { tokens: t.tokens, at: now });
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      if (bytes === void 0) throw new HomeError("not_found");
      return Promise.resolve(bytes);
    });
  }
  /** Removes one log, a photo of a post that was taken back (ADR-0452), and frees its bytes: by the capability that claimed it, or the publication's first. Idempotent. */
  removeLog(id, log, cap) {
    return reply(async () => {
      const owner = await capHash(cap);
      const pub = this.publication(id);
      if (pub === void 0 || pub.deleted === 1) return new Uint8Array(0);
      const claim = this.logClaim(id, log);
      if (pub.owner_hash !== owner && claim !== void 0 && claim !== owner) throw new HomeError("unauthorized");
      if (pub.owner_hash !== owner && claim === void 0 && this.page(id, log, 0) !== void 0) throw new HomeError("unauthorized");
      this.ctx.storage.transactionSync(() => {
        const size = one(this.sql, "SELECT SUM(LENGTH(bytes)) AS n FROM pages WHERE id = ? AND log = ?", id, log)?.n ?? 0;
        run(this.sql, "DELETE FROM pages WHERE id = ? AND log = ?", id, log);
        run(this.sql, "DELETE FROM log_claims WHERE id = ? AND log = ?", id, log);
        run(this.sql, "UPDATE publications SET len = MAX(0, len - ?) WHERE id = ?", size, id);
      });
      return new Uint8Array(0);
    });
  }
  /** Keeps or renews one follower's entry. */
  follow(id, follower, sealed) {
    return reply(() => {
      if (this.publication(id)?.deleted !== 0) throw new HomeError("not_found");
      const key = toBase64Url(id);
      const now = nowSeconds();
      const bucket = this.writes.get(key) ?? { tokens: LIMITS.publicationReadBurst, at: now };
      const t = takeToken(bucket.tokens, bucket.at, now, LIMITS.publicationReadBurst, LIMITS.publicationReadRefillPerSecond);
      this.writes.set(key, { tokens: t.tokens, at: now });
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      if (one(this.sql, "SELECT 1 AS n FROM followers WHERE id = ? AND follower = ?", id, follower) === void 0) {
        run(this.sql, "DELETE FROM followers WHERE id = ? AND seen < ?", id, now - FOLLOWER_SECONDS);
        if ((one(this.sql, "SELECT COUNT(*) AS n FROM followers WHERE id = ?", id)?.n ?? 0) >= LIMITS.maxFollowers) throw new HomeError("quota", { detail: quotaDetail(4, this.env.OM_HARD_FREE_TIER === "1") });
      }
      run(this.sql, "INSERT OR REPLACE INTO followers (id, follower, sealed, seen) VALUES (?, ?, ?, ?)", id, follower, sealed, now);
      return Promise.resolve(new Uint8Array(0));
    });
  }
  unfollow(id, follower) {
    return reply(() => {
      run(this.sql, "DELETE FROM followers WHERE id = ? AND follower = ?", id, follower);
      return Promise.resolve(new Uint8Array(0));
    });
  }
  /** The owner's view, as JSON: how many follow, and the sealed names of those who gave one. */
  followers(id, cap) {
    return reply(async () => {
      const owner = await capHash(cap);
      const pub = this.publication(id);
      if (pub === void 0 || pub.deleted !== 0) throw new HomeError("not_found");
      if (pub.owner_hash !== owner) throw new HomeError("unauthorized");
      run(this.sql, "DELETE FROM followers WHERE id = ? AND seen < ?", id, nowSeconds() - FOLLOWER_SECONDS);
      const rows = all(this.sql, "SELECT follower, sealed FROM followers WHERE id = ? ORDER BY seen DESC", id);
      const named = rows.filter((r) => r.sealed.byteLength > 0).slice(0, LIMITS.maxFollowerNames).map((r) => [toBase64Url(new Uint8Array(r.follower)), toBase64Url(new Uint8Array(r.sealed))]);
      return new TextEncoder().encode(JSON.stringify({ count: rows.length, named }));
    });
  }
  /** Removes every page and leaves the tombstone; also for an id nothing was written to yet. Idempotent. */
  remove(id, cap) {
    return reply(async () => {
      const owner = await capHash(cap);
      const pub = this.publication(id);
      const claimed = pub === void 0 || pub.owner_hash === owner || one(this.sql, "SELECT 1 AS n FROM log_claims WHERE id = ? AND owner_hash = ?", id, owner) !== void 0;
      if (!claimed) throw new HomeError("unauthorized");
      this.ctx.storage.transactionSync(() => {
        run(this.sql, "DELETE FROM pages WHERE id = ?", id);
        run(this.sql, "DELETE FROM log_claims WHERE id = ?", id);
        run(this.sql, "DELETE FROM followers WHERE id = ?", id);
        run(this.sql, "INSERT INTO publications (id, owner_hash, len, deleted) VALUES (?, ?, 0, 1) ON CONFLICT(id) DO UPDATE SET len = 0, deleted = 1", id, owner);
      });
      this.reads.delete(toBase64Url(id));
      return new Uint8Array(0);
    });
  }
};

// src/rooms.ts
import { DurableObject as DurableObject11 } from "cloudflare:workers";
var SCHEMA8 = `
CREATE TABLE IF NOT EXISTS rooms (id BLOB PRIMARY KEY, reg_hash TEXT NOT NULL, next_seq INTEGER NOT NULL, bytes INTEGER NOT NULL, items INTEGER NOT NULL, used_day INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS devices (room BLOB NOT NULL, handle BLOB NOT NULL, read_hash TEXT NOT NULL, write_hash TEXT NOT NULL, PRIMARY KEY (room, handle));
CREATE UNIQUE INDEX IF NOT EXISTS devices_read ON devices (read_hash);
CREATE UNIQUE INDEX IF NOT EXISTS devices_write ON devices (write_hash);
CREATE TABLE IF NOT EXISTS items (room BLOB NOT NULL, seq INTEGER NOT NULL, hash TEXT NOT NULL, bytes BLOB NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (room, seq));
CREATE INDEX IF NOT EXISTS items_hash ON items (room, hash);
CREATE INDEX IF NOT EXISTS items_expiry ON items (expires_at);
CREATE TABLE IF NOT EXISTS bells (room BLOB NOT NULL, handle BLOB NOT NULL, uri TEXT NOT NULL, cap BLOB NOT NULL, local INTEGER NOT NULL, seen INTEGER NOT NULL, rung INTEGER NOT NULL, sent_at INTEGER NOT NULL, day INTEGER NOT NULL, day_count INTEGER NOT NULL, PRIMARY KEY (room, handle));
`;
var DAY3 = 86400;
var BELL_TIMEOUT_MS = 8e3;
var GONE = /* @__PURE__ */ new Set(["unauthorized", "revoked", "not_found", "expired"]);
var BELL_PENDING = "FROM bells b JOIN rooms r ON r.id = b.room WHERE r.next_seq - 1 > MAX(b.seen, b.rung)";
var RoomFanout = class extends DurableObject11 {
  static {
    __name(this, "RoomFanout");
  }
  sql;
  store;
  /** Per-capability buckets, in memory only: a write or a read writes no row for them, and an evicted object starts full again. */
  reads = /* @__PURE__ */ new Map();
  writes = /* @__PURE__ */ new Map();
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA8);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(WAKE_PING, WAKE_PONG));
  }
  /** The least time between two rings of one device; an operational value a deployment may change. */
  get bellSeconds() {
    const n = Number(this.env.OM_ROOM_BELL_SECONDS);
    return this.env.OM_ROOM_BELL_SECONDS !== void 0 && Number.isSafeInteger(n) && n >= 0 ? n : LIMITS.roomBellSeconds;
  }
  get hard() {
    return this.env.OM_HARD_FREE_TIER === "1";
  }
  room(id) {
    return one(this.sql, "SELECT reg_hash, next_seq, bytes, items, used_day FROM rooms WHERE id = ?", id);
  }
  /** The room, if `cap` is its registration capability. An unknown room and a wrong capability are the same answer. */
  async registrar(id, cap) {
    const h = await capHash(cap);
    const r = this.room(id);
    if (r === void 0 || r.reg_hash !== h) throw new HomeError("unauthorized");
    return r;
  }
  /** The handle of the device whose read or write capability this is, or `unauthorized`. */
  async device(id, cap, kind2) {
    const hash = await capHash(cap);
    const row = one(this.sql, `SELECT room, handle FROM devices WHERE ${kind2}_hash = ?`, hash);
    if (row === void 0 || toBase64Url(new Uint8Array(row.room)) !== toBase64Url(id)) throw new HomeError("unauthorized");
    return { handle: new Uint8Array(row.handle), hash };
  }
  touch(id, r, now) {
    const day = Math.floor(now / DAY3);
    if (r.used_day !== day) run(this.sql, "UPDATE rooms SET used_day = ? WHERE id = ?", day, id);
  }
  take(map2, key, now, burst, perSecond) {
    const b = map2.get(key) ?? { tokens: burst, at: now };
    const t = takeToken(b.tokens, b.at, now, burst, perSecond);
    map2.set(key, { tokens: t.tokens, at: now });
    if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
  }
  /** Makes the queue. The same registration capability again succeeds and changes nothing; another one is refused. */
  create(id, cap) {
    return reply(async () => {
      const h = await capHash(cap);
      const r = this.room(id);
      if (r !== void 0) {
        if (r.reg_hash !== h) throw new HomeError("unauthorized");
        return new Uint8Array(0);
      }
      if (all(this.sql, "SELECT 1 FROM rooms").length >= LIMITS.maxRooms) throw new HomeError("quota", { detail: quotaDetail(4, this.hard) });
      const now = nowSeconds();
      run(this.sql, "INSERT INTO rooms (id, reg_hash, next_seq, bytes, items, used_day) VALUES (?, ?, 1, 0, 0, ?)", id, h, Math.floor(now / DAY3));
      await this.schedule();
      return new Uint8Array(0);
    });
  }
  /** Removes the queue, its devices and everything it holds. Idempotent. */
  remove(id, cap) {
    return reply(async () => {
      const h = await capHash(cap);
      const r = this.room(id);
      if (r === void 0) return new Uint8Array(0);
      if (r.reg_hash !== h) throw new HomeError("unauthorized");
      this.drop(id);
      return new Uint8Array(0);
    });
  }
  drop(id) {
    this.ctx.storage.transactionSync(() => {
      run(this.sql, "DELETE FROM items WHERE room = ?", id);
      run(this.sql, "DELETE FROM devices WHERE room = ?", id);
      run(this.sql, "DELETE FROM bells WHERE room = ?", id);
      run(this.sql, "DELETE FROM rooms WHERE id = ?", id);
    });
    this.close(toBase64Url(id));
  }
  /** A new registration capability, for when a device that held the old one may no longer manage the group's devices. */
  rotate(id, cap, next) {
    return reply(async () => {
      const [h, n] = [await capHash(cap), await capHash(next)];
      const r = this.room(id);
      if (r === void 0 || r.reg_hash !== h && r.reg_hash !== n) throw new HomeError("unauthorized");
      run(this.sql, "UPDATE rooms SET reg_hash = ? WHERE id = ?", n, id);
      return new Uint8Array(0);
    });
  }
  /** Registers devices. A handle that is registered again gets the new capabilities and loses the old ones. Past the Home's budget: `quota`. */
  register(id, cap, devices2) {
    return reply(async () => {
      const hashed = await Promise.all(devices2.map(async (d) => ({ handle: d.handle, read: await capHash(d.read), write: await capHash(d.write) })));
      await this.registrar(id, cap);
      const known = new Set(all(this.sql, "SELECT handle FROM devices WHERE room = ?", id).map((r) => toBase64Url(new Uint8Array(r.handle))));
      const added = new Set(hashed.map((d) => toBase64Url(d.handle)).filter((h) => !known.has(h))).size;
      const total = one(this.sql, "SELECT COUNT(*) AS n FROM devices")?.n ?? 0;
      if (total + added > LIMITS.maxRoomDevices) throw new HomeError("quota", { detail: quotaDetail(1, this.hard) });
      const replaced = hashed.map((d) => toBase64Url(d.handle)).filter((h) => known.has(h));
      try {
        this.ctx.storage.transactionSync(() => {
          for (const d of hashed) run(this.sql, "INSERT INTO devices (room, handle, read_hash, write_hash) VALUES (?, ?, ?, ?) ON CONFLICT(room, handle) DO UPDATE SET read_hash = excluded.read_hash, write_hash = excluded.write_hash", id, d.handle, d.read, d.write);
        });
      } catch {
        throw new HomeError("invalid_request", { hint: "a capability is used by another device" });
      }
      for (const h of replaced) this.close(toBase64Url(id), h);
      return new Uint8Array(0);
    });
  }
  /** Removes devices by handle. A handle that is not there is not an error. */
  revoke(id, cap, handles) {
    return reply(async () => {
      await this.registrar(id, cap);
      this.ctx.storage.transactionSync(() => {
        for (const h of handles) {
          run(this.sql, "DELETE FROM devices WHERE room = ? AND handle = ?", id, h);
          run(this.sql, "DELETE FROM bells WHERE room = ? AND handle = ?", id, h);
        }
      });
      for (const h of handles) this.close(toBase64Url(id), toBase64Url(h));
      return new Uint8Array(0);
    });
  }
  /**
   * Appends one item. The same bytes again, while they are held, answer the sequence they got (a retry). Past the queue's bounds the
   * answer is `quota` and the sender falls back to delivering to each device itself.
   */
  append(id, cap, bytes) {
    return reply(async () => {
      if (bytes.length === 0) throw new HomeError("invalid_request");
      if (bytes.length > ROOM_ITEM_MAX_BYTES) throw new HomeError("payload_too_large");
      const hash = toBase64Url(await sha256(bytes));
      const { handle: writer, hash: who } = await this.device(id, cap, "write");
      const r = this.room(id);
      if (r === void 0) throw new HomeError("unauthorized");
      const prior = one(this.sql, "SELECT seq FROM items WHERE room = ? AND hash = ?", id, hash);
      if (prior !== void 0) return encodeRoomReceipt(prior.seq);
      const now = nowSeconds();
      this.take(this.writes, who, now, LIMITS.depositBurst, LIMITS.depositRefillPerSecond);
      if (r.items >= LIMITS.maxRoomItems || r.bytes + bytes.length > LIMITS.maxRoomBytes) throw new HomeError("quota", { detail: quotaDetail(2, this.hard) });
      const seq = r.next_seq;
      this.ctx.storage.transactionSync(() => {
        run(this.sql, "INSERT INTO items (room, seq, hash, bytes, expires_at) VALUES (?, ?, ?, ?, ?)", id, seq, hash, bytes, now + LIMITS.defaultRetentionSeconds);
        run(this.sql, "UPDATE rooms SET next_seq = ?, bytes = bytes + ?, items = items + 1 WHERE id = ?", seq + 1, bytes.length, id);
      });
      this.touch(id, r, now);
      this.broadcast(toBase64Url(id), seq, bytes);
      if (one(this.sql, "SELECT 1 AS x FROM bells WHERE room = ? LIMIT 1", id) !== void 0) {
        this.saw(id, writer, seq);
        await this.alarmBy(now + LIMITS.roomBellDelaySeconds);
      }
      return encodeRoomReceipt(seq);
    });
  }
  /** The items after `after`, oldest first, one page. */
  read(id, cap, after) {
    return reply(async () => {
      const { handle, hash: who } = await this.device(id, cap, "read");
      const r = this.room(id);
      if (r === void 0) throw new HomeError("unauthorized");
      const now = nowSeconds();
      this.take(this.reads, who, now, LIMITS.roomReadBurst, 1 / LIMITS.roomReadRefillSeconds);
      const head3 = r.next_seq - 1;
      const floor = one(this.sql, "SELECT MIN(seq) AS m FROM items WHERE room = ? AND expires_at > ?", id, now)?.m ?? head3 + 1;
      const items = [];
      let size = 0;
      let more = false;
      for (const row of this.sql.exec("SELECT seq, bytes FROM items WHERE room = ? AND seq > ? AND expires_at > ? ORDER BY seq", id, after, now)) {
        const b = new Uint8Array(row.bytes);
        if (items.length >= ROOM_PAGE_MAX_ITEMS || items.length > 0 && size + b.length > ROOM_PAGE_MAX_BYTES) {
          more = true;
          break;
        }
        items.push({ seq: row.seq, bytes: b });
        size += b.length;
      }
      this.touch(id, r, now);
      if (!more) this.saw(id, handle, head3);
      return encodeRoomPage({ items, more, head: head3, floor });
    });
  }
  // ------------------------------------------------------------------------------------------------------------- doorbells
  /**
   * A device asks to be rung when its app is closed (ADR-0332 rule 6): it names its own Home and a deposit capability there.
   * `local` says that this Home is its own, which a Worker cannot reach by address. Only what is written from now on rings.
   */
  bell(id, cap, relayUri, deposit, local) {
    return reply(async () => {
      const { handle } = await this.device(id, cap, "read");
      const head3 = (this.room(id)?.next_seq ?? 1) - 1;
      run(this.sql, "INSERT INTO bells (room, handle, uri, cap, local, seen, rung, sent_at, day, day_count) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0) ON CONFLICT(room, handle) DO UPDATE SET uri = excluded.uri, cap = excluded.cap, local = excluded.local", id, handle, relayUri, deposit, local ? 1 : 0, head3);
      return new Uint8Array(0);
    });
  }
  unbell(id, cap) {
    return reply(async () => {
      const { handle } = await this.device(id, cap, "read");
      run(this.sql, "DELETE FROM bells WHERE room = ? AND handle = ?", id, handle);
      return new Uint8Array(0);
    });
  }
  /** The device has everything up to `seq`. */
  saw(id, handle, seq) {
    run(this.sql, "UPDATE bells SET seen = ? WHERE room = ? AND handle = ? AND seen < ?", seq, id, handle, seq);
  }
  /** Rings the devices that are due, one batch a run, and returns when the next run is wanted (seconds), if any. */
  async ring() {
    const now = nowSeconds();
    const today = Math.floor(now / DAY3);
    const due = all(this.sql, `SELECT b.room, b.handle, b.uri, b.cap, b.local, r.next_seq - 1 AS head, b.day, b.day_count ${BELL_PENDING} AND b.sent_at <= ? AND NOT (b.day = ? AND b.day_count >= ?) LIMIT ?`, now - this.bellSeconds, today, LIMITS.roomBellsPerDay, LIMITS.roomBellBatch + 1);
    const calls = [];
    for (const b of due.slice(0, LIMITS.roomBellBatch)) {
      const [room2, handle] = [new Uint8Array(b.room), new Uint8Array(b.handle)];
      const mine = toBase64Url(handle);
      if (this.ctx.getWebSockets(toBase64Url(room2)).some((ws) => this.attached(ws).handle === mine)) {
        this.saw(room2, handle, b.head);
        continue;
      }
      run(this.sql, "UPDATE bells SET rung = ?, sent_at = ?, day = ?, day_count = ? WHERE room = ? AND handle = ?", b.head, now, today, b.day === today ? b.day_count + 1 : 1, room2, handle);
      calls.push(this.send(b).then((gone) => {
        if (gone) run(this.sql, "DELETE FROM bells WHERE room = ? AND handle = ?", room2, handle);
      }));
    }
    await Promise.all(calls);
    if (due.length > LIMITS.roomBellBatch) return now + 1;
    const next = one(this.sql, `SELECT MIN(b.sent_at) AS m ${BELL_PENDING} AND b.sent_at > ?`, now - this.bellSeconds)?.m;
    return next === null || next === void 0 ? void 0 : next + this.bellSeconds;
  }
  /** One doorbell: an ordinary deposit at the device's own Home. True if that Home says the route is gone. A lost one costs time only. */
  async send(b) {
    const cap = new Uint8Array(b.cap);
    const random = /* @__PURE__ */ __name((n) => crypto.getRandomValues(new Uint8Array(n)), "random");
    const expiresAt = nowSeconds() + DAY3;
    const req = { requestId: random(16), cap, envelope: encodeDoorbell(random, expiresAt), expiresAt };
    try {
      if (b.local === 1) {
        const r = await this.env.QUEUES.get(this.env.QUEUES.idFromName(`q:${toHex(cap.slice(0, 16))}`)).deposit(req);
        return !r.ok && GONE.has(r.error);
      }
      const res = await fetch(new URL("v1/relay/deposit", b.uri), { method: "POST", redirect: "manual", signal: AbortSignal.timeout(BELL_TIMEOUT_MS), headers: { "content-type": "application/cbor" }, body: encodeDepositRequest(req) });
      await res.body?.cancel();
      return res.status === 401 || res.status === 404 || res.status === 410;
    } catch {
      return false;
    }
  }
  async alarmBy(at) {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at * 1e3) await this.store.setAlarm(at * 1e3);
  }
  // ------------------------------------------------------------------------------------------------------------- the socket
  fetch(request) {
    const room2 = new URL(request.url).pathname.slice(1);
    const [client, server] = Object.values(new WebSocketPair());
    const waiting = this.ctx.getWebSockets(room2).filter((ws) => !this.attached(ws).authed);
    for (const ws of waiting.slice(0, Math.max(0, waiting.length - LIMITS.maxRoomWaitingSockets + 1))) {
      try {
        ws.close(WAKE_CLOSE.authTimeout, "too many waiting");
      } catch {
      }
    }
    this.ctx.acceptWebSocket(server, [room2]);
    server.serializeAttachment({ room: room2, authed: false, at: Date.now() });
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": ROOM_SUBPROTOCOL, "Cache-Control": "no-store" } });
  }
  attached(ws) {
    const a = ws.deserializeAttachment();
    return { room: a?.room ?? "", authed: a?.authed === true, at: a?.at ?? 0, ...a?.handle === void 0 ? {} : { handle: a.handle } };
  }
  async webSocketMessage(ws, message) {
    const a = this.attached(ws);
    if (typeof message === "string" || a.authed) {
      ws.close(WAKE_CLOSE.badFrame, "unexpected");
      return;
    }
    if (Date.now() > a.at + WAKE_AUTH_SECONDS * 1e3) {
      ws.close(WAKE_CLOSE.authTimeout, "too late");
      return;
    }
    let id;
    let handle;
    try {
      const cap = decodeRoomSocketAuth(new Uint8Array(message));
      id = fromBase64Url(a.room);
      ({ handle } = await this.device(id, cap, "read"));
    } catch (e) {
      if (e instanceof CborError) {
        ws.close(WAKE_CLOSE.badFrame, "bad frame");
        return;
      }
      if (e instanceof HomeError) {
        ws.close(WAKE_CLOSE.unauthorized, "unauthorized");
        return;
      }
      throw e;
    }
    const mine = toBase64Url(handle);
    for (const other of this.ctx.getWebSockets(a.room)) if (other !== ws && this.attached(other).handle === mine) {
      try {
        other.close(WAKE_CLOSE.superseded, "superseded");
      } catch {
      }
    }
    ws.serializeAttachment({ room: a.room, authed: true, at: a.at, handle: mine });
    ws.send(encodeRoomSocketEvent({ kind: "ready", head: (this.room(id)?.next_seq ?? 1) - 1 }));
  }
  webSocketClose(ws, code) {
    const a = this.attached(ws);
    if (a.authed && a.handle !== void 0) {
      const id = fromBase64Url(a.room);
      this.saw(id, fromBase64Url(a.handle), (this.room(id)?.next_seq ?? 1) - 1);
    }
    try {
      ws.close(code >= 1e3 && code < 5e3 && code !== 1005 && code !== 1006 ? code : 1e3, "bye");
    } catch {
    }
  }
  broadcast(room2, seq, bytes) {
    const sockets = this.ctx.getWebSockets(room2);
    if (sockets.length === 0) return;
    const frame = concat(encodeRoomSocketEvent({ kind: "item", seq, bytes }));
    for (const ws of sockets) if (this.attached(ws).authed) {
      try {
        ws.send(frame);
      } catch {
      }
    }
  }
  close(room2, handle) {
    for (const ws of this.ctx.getWebSockets(room2)) {
      if (handle !== void 0 && this.attached(ws).handle !== handle) continue;
      try {
        ws.close(WAKE_CLOSE.unauthorized, "revoked");
      } catch {
      }
    }
  }
  // ------------------------------------------------------------------------------------------------------------- upkeep
  async schedule(ringAt) {
    if (one(this.sql, "SELECT 1 AS x FROM rooms LIMIT 1") === void 0) return;
    const next = one(this.sql, "SELECT MIN(expires_at) AS m FROM items")?.m;
    const sweep = Math.max(nowSeconds() + DAY3, next ?? 0);
    await this.alarmBy(Math.min(sweep, ringAt ?? sweep));
  }
  async alarm() {
    const now = nowSeconds();
    const gone = all(this.sql, "SELECT room, SUM(LENGTH(bytes)) AS bytes, COUNT(*) AS n FROM items WHERE expires_at <= ? GROUP BY room", now);
    this.ctx.storage.transactionSync(() => {
      for (const g of gone) run(this.sql, "UPDATE rooms SET bytes = bytes - ?, items = items - ? WHERE id = ?", g.bytes, g.n, new Uint8Array(g.room));
      run(this.sql, "DELETE FROM items WHERE expires_at <= ?", now);
    });
    for (const r of all(this.sql, "SELECT id FROM rooms WHERE used_day < ?", Math.floor(now / DAY3) - LIMITS.roomIdleDays)) this.drop(new Uint8Array(r.id));
    await this.schedule(await this.ring());
  }
};

// src/recovery.ts
import { DurableObject as DurableObject12 } from "cloudflare:workers";
var SCHEMA9 = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
CREATE TABLE IF NOT EXISTS records (locator BLOB PRIMARY KEY, write_hash BLOB NOT NULL, env BLOB NOT NULL, etag BLOB NOT NULL, len INTEGER NOT NULL, put_tokens REAL NOT NULL, put_at INTEGER NOT NULL, get_tokens REAL NOT NULL, get_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS inboxes (inbox_id BLOB PRIMARY KEY, cap_hash BLOB NOT NULL, expires_at INTEGER NOT NULL, drain_tokens REAL NOT NULL, drain_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items (seq INTEGER PRIMARY KEY AUTOINCREMENT, id BLOB NOT NULL UNIQUE, inbox_id BLOB NOT NULL, kind INTEGER NOT NULL, bytes BLOB NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS items_inbox ON items (inbox_id, seq);
CREATE TABLE IF NOT EXISTS reqs (inbox_id BLOB NOT NULL, digest BLOB NOT NULL, body_hash BLOB NOT NULL, at INTEGER NOT NULL, expires_at INTEGER NOT NULL, read_tokens REAL NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY (inbox_id, digest));
CREATE INDEX IF NOT EXISTS reqs_digest ON reqs (digest);
CREATE TABLE IF NOT EXISTS vetoes (seq INTEGER PRIMARY KEY AUTOINCREMENT, inbox_id BLOB NOT NULL, digest BLOB NOT NULL, hash BLOB NOT NULL, bytes BLOB NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS vetoes_digest ON vetoes (digest, seq);
CREATE TABLE IF NOT EXISTS veto_log (inbox_id BLOB NOT NULL, at INTEGER NOT NULL, controller INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS veto_read_buckets (bucket INTEGER PRIMARY KEY CHECK (bucket BETWEEN 0 AND 255), tokens REAL NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ops (request_id TEXT PRIMARY KEY, fp TEXT NOT NULL, result BLOB NOT NULL, expires_at INTEGER NOT NULL);
`;
var DAY_SECONDS = 86400;
var HOUR_SECONDS = 3600;
var EMPTY = new Uint8Array(0);
var bytesOf = /* @__PURE__ */ __name((v) => new Uint8Array(v), "bytesOf");
var RecoveryStore = class extends DurableObject12 {
  static {
    __name(this, "RecoveryStore");
  }
  sql;
  store;
  constructor(ctx, env) {
    super(ctx, env);
    this.store = metered(ctx, env);
    this.sql = this.store.sql;
    this.sql.exec(SCHEMA9);
    if (!one(this.sql, "SELECT 1 FROM pragma_table_info('reqs') WHERE name = 'item_id'")) {
      run(this.sql, "ALTER TABLE reqs ADD COLUMN item_id BLOB");
    }
    if (!one(this.sql, "SELECT 1 FROM pragma_table_info('vetoes') WHERE name = 'controller'")) {
      run(this.sql, "ALTER TABLE vetoes ADD COLUMN controller INTEGER NOT NULL DEFAULT 0");
    }
    if (!one(this.sql, "SELECT 1 FROM pragma_table_info('veto_log') WHERE name = 'controller'")) {
      run(this.sql, "ALTER TABLE veto_log ADD COLUMN controller INTEGER NOT NULL DEFAULT 0");
    }
    if (getMeta(this.sql, "veto_read_key") === void 0) {
      setMeta(this.sql, "veto_read_key", randomBytes(32));
    }
  }
  get hard() {
    return this.env.OM_HARD_FREE_TIER === "1";
  }
  // ------------------------------------------------------------------------------------------------ housekeeping
  /** Drops what is past its retention. Records and inboxes go 400 days after their last replace or register; items and board rows after the mailbox retention. */
  purge(now) {
    const skew = LIMITS.skewSeconds;
    run(this.sql, "DELETE FROM items WHERE expires_at + ? < ?", skew, now);
    run(this.sql, "DELETE FROM vetoes WHERE expires_at + ? < ?", skew, now);
    run(this.sql, "DELETE FROM reqs WHERE expires_at + ? < ?", skew, now);
    run(this.sql, "DELETE FROM veto_log WHERE at < ?", now - HOUR_SECONDS);
    run(this.sql, "DELETE FROM records WHERE expires_at + ? < ?", skew, now);
    run(this.sql, "DELETE FROM ops WHERE expires_at < ?", now);
    for (const gone of all(this.sql, "SELECT inbox_id FROM inboxes WHERE expires_at + ? < ?", skew, now)) {
      for (const t of ["items", "reqs", "vetoes", "veto_log", "inboxes"]) run(this.sql, `DELETE FROM ${t} WHERE inbox_id = ?`, gone.inbox_id);
    }
  }
  /** One alarm at the earliest moment something is due to be purged. (Separate queries: the Durable Object SQLite build limits the terms of a compound SELECT.) */
  async schedule() {
    let t;
    for (const table of ["items", "vetoes", "reqs", "records", "inboxes"]) {
      const r = one(this.sql, `SELECT MIN(expires_at) AS t FROM ${table}`)?.t;
      if (r !== null && r !== void 0) t = Math.min(t ?? Infinity, r + LIMITS.skewSeconds);
    }
    const ops = one(this.sql, "SELECT MIN(expires_at) AS t FROM ops")?.t;
    if (ops !== null && ops !== void 0) t = Math.min(t ?? Infinity, ops);
    if (t === void 0) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.store.setAlarm(Math.max(Date.now() + 1e3, t * 1e3 + 1e3));
  }
  async alarm() {
    this.purge(nowSeconds());
    await this.schedule();
  }
  /** The public scope id of this store (32 random bytes made on first use, stable for the life of the store). */
  scopeId() {
    const have = getMeta(this.sql, "scope_id");
    if (have !== void 0 && have !== null && typeof have !== "string" && typeof have !== "number") return Promise.resolve(new Uint8Array(have));
    const fresh = randomBytes(32);
    setMeta(this.sql, "scope_id", fresh);
    return Promise.resolve(fresh);
  }
  /** The determined outcome of an earlier request with this id, if any; the same id with other bytes is `invalid_request` (home-api.md section 5). */
  prior(rid, fp) {
    const p = one(this.sql, "SELECT fp, result FROM ops WHERE request_id = ?", rid);
    if (!p) return void 0;
    if (p.fp !== fp) throw new HomeError("invalid_request", { hint: "request_id reused with different operation" });
    return bytesOf(p.result);
  }
  remember(rid, fp, result, now) {
    run(this.sql, "INSERT OR REPLACE INTO ops (request_id, fp, result, expires_at) VALUES (?, ?, ?, ?)", rid, fp, result, now + LIMITS.idempotencySeconds);
    run(this.sql, "DELETE FROM ops WHERE rowid <= (SELECT MAX(rowid) FROM ops) - ?", LIMITS.maxReplayRows);
  }
  /** A Home-wide bucket kept in `meta`; throws `rate_limited` with the wait when empty. */
  homeBucket(name, now, burst, refillSeconds) {
    const t = takeToken(metaNumber(this.sql, `${name}_tokens`, burst), metaNumber(this.sql, `${name}_at`, now), now, burst, 1 / refillSeconds);
    setMeta(this.sql, `${name}_tokens`, t.tokens);
    setMeta(this.sql, `${name}_at`, now);
    if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
  }
  // ------------------------------------------------------------------------------------------------ records
  /**
   * Put (create or compare-and-swap replace). Returns the new ETag (32 bytes). A create needs the owner's admission (checked by the
   * Worker) and binds SHA-256(write_cap) to the locator; a replace proves the bound capability and `If-Match`. A capability that
   * does not match and a record that is not there are the same `unauthorized`.
   */
  putRecord(a) {
    return reply(async () => {
      const writeHash = await sha256(a.writeCap);
      const etag = await sha256(a.envelope);
      const rid = toHex(await sha256(a.requestId));
      const fp = toHex(await sha256(utf82("recovery-put"), a.locator, writeHash, etag, new Uint8Array([a.create ? 1 : 0]), a.ifMatch ?? EMPTY));
      const now = nowSeconds();
      this.purge(now);
      const L = limitsOf(this.env);
      if (a.envelope.length > L.maxRecoveryRecordBytes) throw new HomeError("payload_too_large");
      const row = one(this.sql, "SELECT * FROM records WHERE locator = ?", a.locator);
      const bound = row !== void 0 && equalBytes(bytesOf(row.write_hash), writeHash);
      if (a.create) {
        if (row) {
          if (!bound) throw new HomeError("unauthorized");
          const done3 = this.prior(rid, fp);
          if (done3) return done3;
          throw new HomeError("stale_generation");
        }
        const done2 = this.prior(rid, fp);
        if (done2) return done2;
        if ((one(this.sql, "SELECT COUNT(*) AS n FROM records")?.n ?? 0) >= L.maxRecoveryRecords) throw new HomeError("quota", { detail: quotaDetail(1, this.hard) });
        this.ctx.storage.transactionSync(() => {
          run(
            this.sql,
            "INSERT INTO records (locator, write_hash, env, etag, len, put_tokens, put_at, get_tokens, get_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            a.locator,
            writeHash,
            a.envelope,
            etag,
            a.envelope.length,
            LIMITS.recoveryPutBurst - 1,
            now,
            LIMITS.recoveryGetBurst,
            now,
            now + LIMITS.recoveryRecordRetentionSeconds
          );
          this.remember(rid, fp, etag, now);
        });
        await this.schedule();
        return etag;
      }
      if (!row || !bound) throw new HomeError("unauthorized");
      const done = this.prior(rid, fp);
      if (done) return done;
      if (a.ifMatch === void 0 || !equalBytes(bytesOf(row.etag), a.ifMatch)) throw new HomeError("stale_generation");
      const t = takeToken(row.put_tokens, row.put_at, now, LIMITS.recoveryPutBurst, 1 / LIMITS.recoveryPutRefillSeconds);
      if (!t.allowed) {
        run(this.sql, "UPDATE records SET put_tokens = ?, put_at = ? WHERE locator = ?", t.tokens, now, a.locator);
        throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      }
      this.ctx.storage.transactionSync(() => {
        run(this.sql, "UPDATE records SET env = ?, etag = ?, len = ?, put_tokens = ?, put_at = ?, expires_at = ? WHERE locator = ?", a.envelope, etag, a.envelope.length, t.tokens, now, now + LIMITS.recoveryRecordRetentionSeconds, a.locator);
        this.remember(rid, fp, etag, now);
      });
      await this.schedule();
      return etag;
    });
  }
  /**
   * Get. Returns `etag (32 bytes) || RecoveryRecordGetResponse`. The read capability is proved by DS-HASH(read_cap) = locator. A wrong
   * capability, an unknown locator and a locator whose record is not there are one answer (`not_found`), and each spends from the
   * Home-wide failed-get bucket, so guessing is bounded without any per-locator state for locators that do not exist.
   */
  getRecord(locator, readCap) {
    return reply(async () => {
      const derived = await recoveryLocator(readCap);
      const now = nowSeconds();
      this.purge(now);
      const match = equalBytes(derived, locator);
      const row = match ? one(this.sql, "SELECT * FROM records WHERE locator = ?", locator) : void 0;
      if (!row) {
        this.homeBucket("failed_get", now, LIMITS.recoveryFailedGetBurst, LIMITS.recoveryFailedGetRefillSeconds);
        throw new HomeError("not_found");
      }
      const t = takeToken(row.get_tokens, row.get_at, now, LIMITS.recoveryGetBurst, 1 / LIMITS.recoveryGetRefillSeconds);
      run(this.sql, "UPDATE records SET get_tokens = ?, get_at = ? WHERE locator = ?", t.tokens, now, locator);
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      return concat(bytesOf(row.etag), encodeRecordGetResponse(bytesOf(row.env)));
    });
  }
  /** Delete; idempotent. A wrong capability and an absent record answer alike (`not_found`, which a client treats as success). */
  deleteRecord(locator, writeCap) {
    return reply(async () => {
      const writeHash = await sha256(writeCap);
      const now = nowSeconds();
      this.purge(now);
      const row = one(this.sql, "SELECT write_hash FROM records WHERE locator = ?", locator);
      if (!row || !equalBytes(bytesOf(row.write_hash), writeHash)) throw new HomeError("not_found");
      run(this.sql, "DELETE FROM records WHERE locator = ?", locator);
      await this.schedule();
      return EMPTY;
    });
  }
  // ------------------------------------------------------------------------------------------------ inbox
  /** Registers (or refreshes) the inbox of one account. The Worker has required the owner's admission. A different capability for a registered inbox is `unauthorized`. */
  registerInbox(inboxId, cap, requestId) {
    return reply(async () => {
      const capHash2 = await sha256(cap);
      const rid = toHex(await sha256(requestId));
      const fp = toHex(await sha256(utf82("recovery-register"), inboxId, capHash2));
      const now = nowSeconds();
      this.purge(now);
      const L = limitsOf(this.env);
      const row = one(this.sql, "SELECT * FROM inboxes WHERE inbox_id = ?", inboxId);
      if (row) {
        if (!equalBytes(bytesOf(row.cap_hash), capHash2)) throw new HomeError("unauthorized");
        if (this.prior(rid, fp)) return EMPTY;
        this.remember(rid, fp, EMPTY, now);
        run(this.sql, "UPDATE inboxes SET expires_at = ? WHERE inbox_id = ?", now + LIMITS.recoveryInboxRetentionSeconds, inboxId);
        await this.schedule();
        return EMPTY;
      }
      if (this.prior(rid, fp)) return EMPTY;
      if ((one(this.sql, "SELECT COUNT(*) AS n FROM inboxes")?.n ?? 0) >= L.maxRecoveryInboxes) throw new HomeError("quota", { detail: quotaDetail(1, this.hard) });
      this.ctx.storage.transactionSync(() => {
        run(this.sql, "INSERT INTO inboxes (inbox_id, cap_hash, expires_at, drain_tokens, drain_at) VALUES (?, ?, ?, ?, ?)", inboxId, capHash2, now + LIMITS.recoveryInboxRetentionSeconds, LIMITS.recoveryDrainBurst, now);
        this.remember(rid, fp, EMPTY, now);
      });
      await this.schedule();
      return EMPTY;
    });
  }
  /** The inbox a capability opens; an absent inbox and a wrong capability are the same `unauthorized`. */
  async authInbox(inboxId, cap) {
    const capHash2 = await sha256(cap);
    const row = one(this.sql, "SELECT * FROM inboxes WHERE inbox_id = ?", inboxId);
    const same = equalBytes(row ? bytesOf(row.cap_hash) : new Uint8Array(32), capHash2);
    if (!row || !same) throw new HomeError("unauthorized");
    return row;
  }
  /** Items in arrival order, `{item_id, kind, bytes}` and no timestamp; ack removes. A cursor (the last sequence, 8 bytes) is present only when more items wait. */
  drain(inboxId, cap, pageSize) {
    return reply(async () => {
      const now = nowSeconds();
      this.purge(now);
      const row = await this.authInbox(inboxId, cap);
      const t = takeToken(row.drain_tokens, row.drain_at, now, LIMITS.recoveryDrainBurst, 1 / LIMITS.recoveryDrainRefillSeconds);
      run(this.sql, "UPDATE inboxes SET drain_tokens = ?, drain_at = ? WHERE inbox_id = ?", t.tokens, now, inboxId);
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      const n = Math.min(pageSize ?? INBOX_DRAIN_PAGE_MAX, INBOX_DRAIN_PAGE_MAX);
      const rows = all(this.sql, "SELECT seq, id, kind, bytes FROM items WHERE inbox_id = ? ORDER BY seq LIMIT ?", inboxId, n + 1);
      const page2 = rows.slice(0, n);
      const items = page2.map((r) => ({ id: bytesOf(r.id), kind: r.kind === 2 ? 2 : 1, bytes: bytesOf(r.bytes) }));
      const last = page2[page2.length - 1];
      let cursor;
      if (rows.length > n && last) {
        cursor = new Uint8Array(8);
        new DataView(cursor.buffer).setBigUint64(0, BigInt(last.seq));
      }
      return encodeInboxDrainResponse({ items, ...cursor ? { cursor } : {} });
    });
  }
  /** Removes the named items; an id that is not there is success-equivalent. */
  ack(inboxId, cap, ids) {
    return reply(async () => {
      this.purge(nowSeconds());
      await this.authInbox(inboxId, cap);
      for (const id of ids) run(this.sql, "DELETE FROM items WHERE inbox_id = ? AND id = ?", inboxId, id);
      await this.schedule();
      return EMPTY;
    });
  }
  // ------------------------------------------------------------------------------------------------ fan-out and veto (shape-checked posts)
  /**
   * Appends a signed request to the inbox of its account when one is registered. Always `Empty`: the answer is the same whether or not
   * an inbox exists, and when a per-inbox limit or a full inbox drops the item. Only the Home-wide post bucket answers `rate_limited`.
   */
  fanout(a) {
    return reply(async () => {
      const signedHash = await sha256(a.signed);
      const digest = await recoveryRequestDigest(a.body);
      const inboxId = await recoveryInboxId(a.accountId, a.recoveryEpoch);
      const rid = toHex(await sha256(a.requestId));
      const fp = toHex(await sha256(utf82("recovery-fanout"), signedHash));
      const now = nowSeconds();
      this.purge(now);
      if (this.prior(rid, fp)) return EMPTY;
      this.homeBucket("post", now, LIMITS.recoveryPostBurst, LIMITS.recoveryPostRefillSeconds);
      const expires = now + LIMITS.maxRetentionSeconds;
      const changed = this.ctx.storage.transactionSync(() => {
        this.remember(rid, fp, EMPTY, now);
        if (!one(this.sql, "SELECT 1 FROM inboxes WHERE inbox_id = ?", inboxId)) return false;
        const held2 = one(
          this.sql,
          "SELECT body_hash, expires_at, item_id FROM reqs WHERE inbox_id = ? AND digest = ?",
          inboxId,
          digest
        );
        if (held2 && (!equalBytes(bytesOf(held2.body_hash), signedHash) || expires - held2.expires_at < DAY_SECONDS)) return false;
        const existing = held2?.item_id ? one(this.sql, "SELECT id FROM items WHERE id = ? AND inbox_id = ?", bytesOf(held2.item_id), inboxId) : held2 && one(this.sql, "SELECT id FROM items WHERE inbox_id = ? AND kind = 1 AND bytes = ?", inboxId, a.signed);
        if (existing) {
          const id = bytesOf(existing.id);
          run(this.sql, "UPDATE items SET expires_at = ? WHERE id = ? AND inbox_id = ?", expires, id, inboxId);
          run(this.sql, "UPDATE reqs SET expires_at = ?, item_id = ? WHERE inbox_id = ? AND digest = ?", expires, id, inboxId, digest);
          return true;
        }
        const pending = one(this.sql, "SELECT COUNT(*) AS n FROM items WHERE inbox_id = ? AND kind = 1", inboxId)?.n ?? 0;
        if (pending >= LIMITS.recoveryPendingRequests) return false;
        if (!held2) {
          const counts = one(this.sql, "SELECT COUNT(*) AS total, COUNT(CASE WHEN at > ? THEN 1 END) AS recent FROM reqs WHERE inbox_id = ?", now - DAY_SECONDS, inboxId);
          const maxHeld = LIMITS.recoveryRequestsPerDay * Math.ceil((LIMITS.maxRetentionSeconds + LIMITS.skewSeconds) / DAY_SECONDS);
          if (counts && (counts.recent >= LIMITS.recoveryRequestsPerDay || counts.total >= maxHeld)) return false;
        }
        const itemId = randomBytes(16);
        run(this.sql, "INSERT INTO reqs (inbox_id, digest, body_hash, at, expires_at, read_tokens, read_at, item_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(inbox_id, digest) DO UPDATE SET expires_at = excluded.expires_at, item_id = excluded.item_id", inboxId, digest, signedHash, now, expires, LIMITS.recoveryVetoReadBurst, now, itemId);
        run(this.sql, "INSERT INTO items (id, inbox_id, kind, bytes, expires_at) VALUES (?, ?, 1, ?, ?)", itemId, inboxId, a.signed, expires);
        return true;
      });
      if (changed) await this.schedule();
      return EMPTY;
    });
  }
  /**
   * Accepts a veto only when the inbox of its account holds, or has held within the item retention and since had acknowledged, a
   * request with that digest (the digest is kept after an ack so a controller that drained a request can still veto it). Otherwise it is
   * dropped and answered like a success.
   */
  postVeto(a) {
    return reply(async () => {
      const hash = await sha256(a.body);
      const inboxId = await recoveryInboxId(a.accountId, a.recoveryEpoch);
      const capHash2 = a.cap === void 0 ? void 0 : await sha256(a.cap);
      const rid = toHex(await sha256(a.requestId));
      const fp = toHex(await sha256(utf82("recovery-veto"), hash));
      const now = nowSeconds();
      this.purge(now);
      if (this.prior(rid, fp)) return EMPTY;
      this.homeBucket("post", now, LIMITS.recoveryPostBurst, LIMITS.recoveryPostRefillSeconds);
      const changed = this.ctx.storage.transactionSync(() => {
        this.remember(rid, fp, EMPTY, now);
        const inbox = one(this.sql, "SELECT cap_hash FROM inboxes WHERE inbox_id = ?", inboxId);
        if (!inbox) return false;
        const controller = Number(capHash2 !== void 0 && equalBytes(bytesOf(inbox.cap_hash), capHash2));
        if (!one(this.sql, "SELECT 1 FROM reqs WHERE inbox_id = ? AND digest = ?", inboxId, a.requestDigest)) return false;
        if (one(this.sql, "SELECT 1 FROM vetoes WHERE digest = ? AND hash = ? AND controller = ?", a.requestDigest, hash, controller)) return false;
        const n = /* @__PURE__ */ __name((q, ...b) => one(this.sql, q, ...b)?.n ?? 0, "n");
        const hourly = controller ? LIMITS.recoveryControllerVetoesPerHour : LIMITS.recoveryVetoesPerHour;
        if (n("SELECT COUNT(*) AS n FROM veto_log WHERE inbox_id = ? AND controller = ? AND at > ?", inboxId, controller, now - HOUR_SECONDS) >= hourly) return false;
        const capacity = controller ? LIMITS.recoveryControllerVetoesPerDigest : LIMITS.recoveryPendingVetoesPerDigest;
        if (n("SELECT COUNT(*) AS n FROM vetoes WHERE digest = ? AND controller = ?", a.requestDigest, controller) >= capacity) return false;
        const inboxFull = n("SELECT COUNT(*) AS n FROM items WHERE inbox_id = ? AND kind = 2", inboxId) >= LIMITS.recoveryPendingVetoes;
        if (!controller && (inboxFull || n("SELECT COUNT(*) AS n FROM vetoes WHERE inbox_id = ? AND controller = 0", inboxId) >= LIMITS.recoveryPendingVetoes)) return false;
        const expires = now + LIMITS.maxRetentionSeconds;
        run(this.sql, "INSERT INTO veto_log (inbox_id, at, controller) VALUES (?, ?, ?)", inboxId, now, controller);
        run(this.sql, "INSERT INTO vetoes (inbox_id, digest, hash, bytes, expires_at, controller) VALUES (?, ?, ?, ?, ?, ?)", inboxId, a.requestDigest, hash, a.signed, expires, controller);
        if (!inboxFull) run(this.sql, "INSERT INTO items (id, inbox_id, kind, bytes, expires_at) VALUES (?, ?, 2, ?, ?)", randomBytes(16), inboxId, a.signed, expires);
        return true;
      });
      if (changed) await this.schedule();
      return EMPTY;
    });
  }
  /** Pace all board reads by the same keyed 256-bucket rule, then return controller entries first (ADR-0226 §§3–4). */
  vetoes(digest) {
    return reply(async () => {
      const secret = getMeta(this.sql, "veto_read_key");
      if (secret === void 0 || secret === null || typeof secret === "string" || typeof secret === "number") throw new HomeError("retryable");
      const key = await crypto.subtle.importKey("raw", bytesOf(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytesOf(digest)));
      const bucket = mac[0] ?? 0;
      const now = nowSeconds();
      this.purge(now);
      const burst = LIMITS.recoveryVetoReadBurst;
      const row = one(this.sql, "SELECT tokens, at FROM veto_read_buckets WHERE bucket = ?", bucket);
      const t = takeToken(row?.tokens ?? burst, row?.at ?? now, now, burst, 1 / LIMITS.recoveryVetoReadRefillSeconds);
      run(this.sql, "INSERT INTO veto_read_buckets (bucket, tokens, at) VALUES (?, ?, ?) ON CONFLICT(bucket) DO UPDATE SET tokens = excluded.tokens, at = excluded.at", bucket, t.tokens, now);
      if (!t.allowed) throw new HomeError("rate_limited", { retryAfterSeconds: t.waitSeconds });
      const list2 = all(this.sql, "SELECT bytes FROM vetoes WHERE digest = ? ORDER BY controller DESC, seq LIMIT ?", digest, LIMITS.recoveryPendingVetoesPerDigest + LIMITS.recoveryControllerVetoesPerDigest).map((r) => bytesOf(r.bytes));
      return encodeVetoList(list2);
    });
  }
};

// src/index.ts
var hex3 = /* @__PURE__ */ __name((b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""), "hex");
var queueOf = /* @__PURE__ */ __name((env, cap) => env.QUEUES.get(env.QUEUES.idFromName(`q:${hex3(cap.slice(0, 16))}`)), "queueOf");
var introOf = /* @__PURE__ */ __name((env, cap) => env.INTRO.get(env.INTRO.idFromName(`i:${hex3(cap.slice(0, 8))}`)), "introOf");
var BODY_MAX = LIMITS.maxDepositBytes + 2048;
var spoolOf = /* @__PURE__ */ __name((env) => env.BLOBS?.get(env.BLOBS.idFromName("spool")), "spoolOf");
var mirrorOf = /* @__PURE__ */ __name((env) => env.PUBLICATIONS?.get(env.PUBLICATIONS.idFromName("mirror")), "mirrorOf");
var recoveryOf = /* @__PURE__ */ __name((env) => env.RECOVERY?.get(env.RECOVERY.idFromName("store")), "recoveryOf");
var recoveryScope;
async function scopeOf(env) {
  if (!recoveryOn(env)) return void 0;
  if (recoveryScope !== void 0) return recoveryScope;
  const store = recoveryOf(env);
  if (!store) return void 0;
  try {
    recoveryScope = toBase64Url(await store.scopeId());
    await chargeCalls(env, 1);
  } catch {
  }
  return recoveryScope;
}
__name(scopeOf, "scopeOf");
var wellFormed = /* @__PURE__ */ __name((cap, prefix) => cap.length >= prefix + 16 && cap.length <= 96, "wellFormed");
var Bad = class extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
  static {
    __name(this, "Bad");
  }
};
async function body(request, max) {
  if (request.method !== "POST" && request.method !== "PUT") throw new Bad("invalid_request");
  const b = await readBody(request, max);
  if (b === void 0) throw new Bad("payload_too_large");
  return b;
}
__name(body, "body");
function parse(f, b) {
  try {
    return f(b);
  } catch (e) {
    if (e instanceof CborError) throw new Bad("invalid_request");
    throw e;
  }
}
__name(parse, "parse");
function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
__name(sameHex, "sameHex");
async function presented(request) {
  const h = request.headers.get(ADMISSION_HEADER);
  if (h === null) return void 0;
  let secret;
  try {
    secret = fromBase64Url(h.trim());
  } catch {
    return void 0;
  }
  return secret.length === 32 ? admissionHash(secret) : void 0;
}
__name(presented, "presented");
async function admitted(request, env, only) {
  const hashes = only ?? admissionHashes(env);
  if (hashes.length === 0) return !admissionConfigured(env);
  const got = await presented(request);
  if (got === void 0) return false;
  let ok2 = false;
  for (const want of hashes) ok2 = sameHex(got, want) || ok2;
  return ok2;
}
__name(admitted, "admitted");
var OWNER = { id: "", guest: false };
var registryOf = /* @__PURE__ */ __name((env) => env.GUESTS?.get(env.GUESTS.idFromName("guests")), "registryOf");
async function admittedOwn(request, env) {
  if (await admitted(request, env)) return "";
  const reg = devicesOn(env) ? registryOf(env) : void 0;
  const got = reg === void 0 ? void 0 : await presented(request);
  return reg === void 0 || got === void 0 ? false : reg.deviceOf(got);
}
__name(admittedOwn, "admittedOwn");
async function admittedAs(request, env, key) {
  if (await admitted(request, env)) return OWNER;
  const reg = devicesOn(env) ? registryOf(env) : void 0;
  const got = reg === void 0 ? void 0 : await presented(request);
  return reg === void 0 || got === void 0 ? false : reg.admit(got, key, nowS(), sponsorshipOn(env), reviewOn(env));
}
__name(admittedAs, "admittedAs");
async function admittedOwnOrTester(request, env) {
  if (await admittedOwn(request, env) !== false) return true;
  const reg = reviewOn(env) ? registryOf(env) : void 0;
  const got = reg === void 0 ? void 0 : await presented(request);
  return reg !== void 0 && got !== void 0 && await reg.testerOf(got, nowS()) !== false;
}
__name(admittedOwnOrTester, "admittedOwnOrTester");
var nowS = /* @__PURE__ */ __name(() => Math.floor(Date.now() / 1e3), "nowS");
async function admittedGuest(request, env) {
  const reg = sponsorshipOn(env) ? registryOf(env) : void 0;
  const got = reg === void 0 ? void 0 : await presented(request);
  const g = reg === void 0 || got === void 0 ? false : await reg.guestOf(got, nowS());
  return g === false ? false : { id: g.guest_id, until: g.expires_at };
}
__name(admittedGuest, "admittedGuest");
var GUEST_ID = /^[0-9a-f]{32}$/;
var jsonBody = /* @__PURE__ */ __name(async (request, max) => {
  const b = await readBody(request, max);
  if (b === void 0) throw new Bad("payload_too_large");
  try {
    const v = JSON.parse(new TextDecoder().decode(b));
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Bad("invalid_request");
    return v;
  } catch (e) {
    if (e instanceof Bad) throw e;
    throw new Bad("invalid_request");
  }
}, "jsonBody");
var hexKey = /* @__PURE__ */ __name((s, len) => typeof s === "string" && s.length === len && /^[0-9a-f]+$/.test(s) ? s : void 0, "hexKey");
async function guests(request, env, path) {
  if (!sponsorshipOn(env) || env.GUESTS === void 0) return fail2("not_found");
  const reg = env.GUESTS.get(env.GUESTS.idFromName("guests"));
  const m = request.method;
  const hashOf = /* @__PURE__ */ __name(async (b64) => {
    if (typeof b64 !== "string") return void 0;
    try {
      const raw = fromBase64Url(b64);
      return raw.length === 24 ? hex3(await sha256(raw)) : void 0;
    } catch {
      return void 0;
    }
  }, "hashOf");
  if (path === "/v1/sponsorship/redeem") {
    if (m !== "POST") return fail2("invalid_request");
    const b = await jsonBody(request, 512);
    const pass = await hashOf(b["pass"]);
    const adm = hexKey(b["admission_hash"], 64);
    if (pass === void 0 || adm === void 0) return fail2("invalid_request");
    try {
      const o = await reg.redeem(pass, adm, nowS());
      if (!o.ok) return fail2(o.error);
      const r = o.value;
      return privateJson({ guest_id: r.guest_id, expires_at: r.expires_at, limits: { queue_items: GUEST_LIMITS.maxQueueItems, queue_bytes: GUEST_LIMITS.maxQueueBytes, deposit_bytes: GUEST_LIMITS.maxDepositBytes, resources: GUEST_LIMITS.resources } });
    } catch (e) {
      if (e instanceof HomeError) return fail2(e.errorName);
      throw e;
    }
  }
  if (path === "/v1/sponsorship/self") {
    if (m !== "DELETE") return fail2("invalid_request");
    const moved = new URL(request.url).searchParams.get("moved") === "1";
    const h = request.headers.get(ADMISSION_HEADER);
    let secret;
    try {
      secret = h === null ? void 0 : fromBase64Url(h.trim());
    } catch {
      secret = void 0;
    }
    if (secret === void 0 || secret.length !== 32) return fail2("unauthorized");
    await reg.release(await admissionHash(secret), nowS(), moved);
    return ok(new Uint8Array(0));
  }
  if (path === "/v1/sponsorship/passes") {
    const maker = await admittedOwn(request, env);
    if (maker === false) return fail2("unauthorized");
    if (m !== "POST") return fail2("invalid_request");
    const b = await jsonBody(request, 512);
    const expires = b["expires_at"];
    if (typeof expires !== "number" || !Number.isSafeInteger(expires)) return fail2("invalid_request");
    const pass = new Uint8Array(24);
    crypto.getRandomValues(pass);
    const minted = await reg.mint(hex3(await sha256(pass)), expires, nowS(), maker, b["unapproved"] === true);
    if (!minted.ok) return fail2(minted.error);
    return privateJson({ pass: toBase64Url(pass) });
  }
  if (path === "/v1/sponsorship/guests/place") {
    if (await admittedOwn(request, env) === false) return fail2("unauthorized");
    if (m !== "POST") return fail2("invalid_request");
    const b = await jsonBody(request, 512);
    const keep = b["keep"];
    let cap;
    try {
      cap = typeof b["cap"] === "string" ? fromBase64Url(b["cap"]) : void 0;
    } catch {
      cap = void 0;
    }
    if (cap === void 0 || !wellFormed(cap, 16) || cap.length > 64 || typeof keep !== "boolean") return fail2("invalid_request");
    const guest = await queueOf(env, cap).guestMaker(cap);
    if (guest !== "") await reg.settle(guest, keep, nowS());
    return ok(new Uint8Array(0));
  }
  if (!await admitted(request, env)) return fail2("unauthorized");
  if (path === "/v1/sponsorship/guests") return m === "GET" ? privateJson(await reg.list(nowS())) : fail2("invalid_request");
  const one2 = /^\/v1\/sponsorship\/guests\/([0-9a-f]{32})$/.exec(path);
  if (one2 !== null && GUEST_ID.test(one2[1] ?? "")) {
    if (m !== "DELETE") return fail2("invalid_request");
    await reg.remove(one2[1] ?? "", nowS());
    return ok(new Uint8Array(0));
  }
  return fail2("not_found");
}
__name(guests, "guests");
async function devices(request, env, path) {
  const reg = devicesOn(env) ? registryOf(env) : void 0;
  if (reg === void 0) return fail2("not_found");
  if (!await admitted(request, env)) return fail2("unauthorized");
  if (path === DEVICES_PATH) {
    if (request.method === "GET") return privateJson({ devices: await reg.devices() });
    if (request.method !== "POST") return fail2("invalid_request");
    const hash2 = (await jsonBody(request, 256))["admission_hash"];
    if (!isAdmissionHash(hash2)) return fail2("invalid_request");
    const o = await reg.admitDevice(hash2, nowS());
    return o.ok ? ok(new Uint8Array(0)) : fail2(o.error);
  }
  const hash = path.slice(DEVICES_PATH.length + 1);
  if (!isAdmissionHash(hash)) return fail2("not_found");
  if (request.method !== "DELETE") return fail2("invalid_request");
  await reg.removeDevice(hash, nowS());
  return ok(new Uint8Array(0));
}
__name(devices, "devices");
async function review(request, env, path) {
  const reg = reviewOn(env) ? registryOf(env) : void 0;
  if (reg === void 0) return fail2("not_found");
  const m = request.method;
  if (path === "/v1/review/redeem") {
    if (m !== "POST") return fail2("invalid_request");
    const b = await jsonBody(request, 512);
    let token;
    try {
      token = typeof b["token"] === "string" ? fromBase64Url(b["token"]) : void 0;
    } catch {
      token = void 0;
    }
    const adm = hexKey(b["admission_hash"], 64);
    if (token?.length !== 32 || adm === void 0) return fail2("invalid_request");
    const o = await reg.redeemReview(hex3(await sha256(token)), adm, nowS());
    return o.ok ? privateJson({ ...o.value, limits: { queue_items: GUEST_LIMITS.maxQueueItems, queue_bytes: GUEST_LIMITS.maxQueueBytes, deposit_bytes: GUEST_LIMITS.maxDepositBytes, resources: TESTER_LIMITS.resources } }) : fail2(o.error);
  }
  if (path === "/v1/review/self") {
    if (m !== "GET") return fail2("invalid_request");
    const got = await presented(request);
    const state = got === void 0 ? void 0 : await reg.testerState(got, nowS());
    return state === void 0 ? fail2("unauthorized") : privateJson(state);
  }
  if (!await admitted(request, env)) return fail2("unauthorized");
  if (path === "/v1/review/links") {
    if (m === "GET") return privateJson({ links: await reg.links(nowS()) });
    if (m !== "POST") return fail2("invalid_request");
    const b = await jsonBody(request, 512);
    const label = b["label"], limit = b["limit"] ?? TESTER_LIMITS.defaultLiveAccounts;
    const expires = b["expires_at"] === void 0 ? nowS() + TESTER_LIMITS.linkDays * DAY : b["expires_at"];
    if (typeof label !== "string" || label.length > TESTER_LIMITS.labelChars) return fail2("invalid_request");
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 2 || limit > TESTER_LIMITS.maxLiveAccounts) return fail2("invalid_request");
    if (expires !== null && (typeof expires !== "number" || !Number.isSafeInteger(expires))) return fail2("invalid_request");
    const token = new Uint8Array(32);
    crypto.getRandomValues(token);
    const made = await reg.makeLink(hex3(await sha256(token)), label, expires, limit, nowS());
    return made.ok ? privateJson({ id: made.value.id, token: toBase64Url(token) }) : fail2(made.error);
  }
  const link = /^\/v1\/review\/links\/([0-9a-f]{32})$/.exec(path);
  if (link === null) return fail2("not_found");
  if (m !== "DELETE") return fail2("invalid_request");
  await reg.revokeLink(link[1] ?? "", nowS());
  return ok(new Uint8Array(0));
}
__name(review, "review");
var SFU_BODY_MAX = 2e4;
var SFU_OWNER_PATHS = /* @__PURE__ */ new Set([MEDIA_SFU_PATHS.rooms, MEDIA_SFU_PATHS.revoke, MEDIA_SFU_PATHS.add, MEDIA_SFU_PATHS.renew, MEDIA_SFU_PATHS.delete]);
var SFU_PATHS = new Set(Object.values(MEDIA_SFU_PATHS));
var roomOf = /* @__PURE__ */ __name((env, roomId) => env.SFU?.get(env.SFU.idFromName(`r:${hex3(roomId)}`)), "roomOf");
async function sfuRoute(request, env, path) {
  if (!sfuOn(env)) return fail2("not_found");
  const m = request.method;
  if (SFU_OWNER_PATHS.has(path)) {
    if (m !== "POST") return fail2("invalid_request");
    if (await admittedOwn(request, env) === false) return fail2("unauthorized");
    const b = await body(request, 256);
    if (path === MEDIA_SFU_PATHS.rooms) {
      const r = parse(decodeSfuRoomRequest, b);
      const roomId2 = (await sha256(new TextEncoder().encode("OM-MEDIA-SFU-ROOM-ID-v1"), r.id)).slice(0, 16);
      const room4 = roomOf(env, roomId2);
      return room4 === void 0 ? fail2("not_found") : fromReply(await room4.create(roomId2, r.seats));
    }
    if (path === MEDIA_SFU_PATHS.revoke) {
      const r = parse(decodeSfuRevoke, b);
      const room4 = roomOf(env, r.roomId);
      return room4 === void 0 ? fail2("not_found") : fromReply(await room4.revoke(r.indexes));
    }
    if (path === MEDIA_SFU_PATHS.add) {
      const r = parse(decodeSfuAdd, b);
      const room4 = roomOf(env, r.roomId);
      return room4 === void 0 ? fail2("not_found") : fromReply(await room4.add(r.count));
    }
    const room3 = roomOf(env, parse(decodeSfuRoomRef, b));
    if (room3 === void 0) return fail2("not_found");
    return fromReply(path === MEDIA_SFU_PATHS.renew ? await room3.renew() : await room3.remove());
  }
  const cap = bearer(request);
  const header = request.headers.get(MEDIA_SFU_ROOM_HEADER);
  let roomId;
  try {
    roomId = header === null ? void 0 : fromBase64Url(header.trim());
  } catch {
    roomId = void 0;
  }
  if (cap?.length !== 32 || roomId?.length !== 16) return fail2("unauthorized");
  const room2 = roomOf(env, roomId);
  if (room2 === void 0) return fail2("not_found");
  switch (path) {
    case MEDIA_SFU_PATHS.session:
      return m === "POST" ? fromReply(await room2.session(cap, parse(decodeSfuSession, await body(request, SFU_BODY_MAX)))) : fail2("invalid_request");
    case MEDIA_SFU_PATHS.tracks:
      return m === "GET" ? fromReply(await room2.tracks(cap)) : fail2("invalid_request");
    case MEDIA_SFU_PATHS.pull:
      return m === "POST" ? fromReply(await room2.pull(cap, parse(decodeSfuPull, await body(request, SFU_BODY_MAX)))) : fail2("invalid_request");
    case MEDIA_SFU_PATHS.renegotiate:
      return m === "PUT" ? fromReply(await room2.renegotiate(cap, parse(decodeSfuRenegotiate, await body(request, SFU_BODY_MAX)))) : fail2("invalid_request");
    case MEDIA_SFU_PATHS.close:
      return m === "PUT" ? fromReply(await room2.close(cap, parse(decodeSfuClose, await body(request, 1024)))) : fail2("invalid_request");
    default:
      return fail2("not_found");
  }
}
__name(sfuRoute, "sfuRoute");
var KEY_FETCH_PATH = "/v1/keys/fetch";
var routedCalls = /* @__PURE__ */ __name((request, path, env) => request.method !== "OPTIONS" && path.startsWith("/v1/") && path !== KEY_FETCH_PATH && path !== MEDIA_TURN_PATH && path !== RELEASE_PATH && !(path === USAGE_PATH && admissionHashes(env).length > 0) ? 1 : 0, "routedCalls");
async function chargeCalls(env, made) {
  if (made <= 0 || !usageOn(env) || env.USAGE === void 0) return;
  try {
    await env.USAGE.get(env.USAGE.idFromName("meter")).charge(made + 1);
  } catch {
  }
}
__name(chargeCalls, "chargeCalls");
var QUIET_DEPOSIT_PATH = "/v1/relay/deposit-quiet";
var PRESENCE_PATH = "/v1/relay/presence";
function heldFrom(request, path) {
  if (path.startsWith(`${PUBLICATIONS_PATH}/`)) return request.method === "GET" ? 1 : request.method === "PUT" ? 2 : 0;
  if (path.startsWith(`${ROOMS_PATH}/`)) return request.method === "PUT" || request.method === "POST" && path.endsWith("/devices") ? 2 : request.method === "POST" && path.endsWith("/items") ? 3 : 0;
  if (path.startsWith("/v1/pool/")) return request.method === "PUT" ? 2 : 0;
  if (request.method !== "POST") return 0;
  if (path === QUIET_DEPOSIT_PATH || path === PRESENCE_PATH) return 1;
  if (path === "/v1/blobs") return 2;
  return path === "/v1/relay/queues" || path === "/v1/relay/deposit" || path === "/v1/intro/requests" ? 3 : 0;
}
__name(heldFrom, "heldFrom");
var held = /* @__PURE__ */ __name(() => fail2("quota", { detail: quotaDetail(3, true) }), "held");
var tally;
async function count(request, env) {
  if (!usageOn(env) || env.USAGE === void 0) return void 0;
  const b = tally ??= new UsageBatch(batchSizeOf(env.OM_USAGE_BATCH));
  const path = new URL(request.url).pathname;
  const now = Math.floor(Date.now() / 1e3);
  const day = Math.floor(now / DAY);
  const seen = b.view(day);
  const near = seen !== void 0 && classify(seen, ceilings(env)) !== "healthy";
  const send = b.add(now, routedCalls(request, path, env), path === USAGE_PATH, near);
  if (send === void 0) {
    const snapshot = b.view(day);
    return snapshot === void 0 ? { state: "unknown", level: 0, snapshot: void 0 } : { state: classify(snapshot, ceilings(env)), level: shedLevel(snapshot, ceilings(env)), snapshot };
  }
  const entries = send.map((e) => e.day === day ? { ...e, durable: e.durable + 1 } : e);
  try {
    const snapshot = await env.USAGE.get(env.USAGE.idFromName("meter")).noteBatch(entries);
    b.settle(snapshot);
    return { state: classify(snapshot, ceilings(env)), level: shedLevel(snapshot, ceilings(env)), snapshot };
  } catch {
    b.restore(send);
    return { state: "unknown", level: 0, snapshot: void 0 };
  }
}
__name(count, "count");
async function route(request, env, counted) {
  const url = new URL(request.url);
  const path = url.pathname;
  const m = request.method;
  if (m === "OPTIONS") return preflight();
  if (path === "/.well-known/om-provider-capabilities") return m === "GET" ? json2(capabilitiesDocument(env, await scopeOf(env))) : fail2("invalid_request");
  if (path === "/v1/time") return m === "GET" ? privateJson({ now: nowS() }) : fail2("invalid_request");
  if (path === "/.well-known/om") {
    if (env.OM_DISCOVERY === "0") return fail2("not_found");
    return m === "GET" ? json2({ om_discovery: 1, directory: url.origin }) : fail2("invalid_request");
  }
  const from = heldFrom(request, path);
  if (from > 0 && (counted?.level ?? 0) >= from) return held();
  if (SFU_PATHS.has(path)) return sfuRoute(request, env, path);
  if (path === MEDIA_TURN_PATH) {
    const backend = turnBackendOf(env);
    if (!backend || !mediaCapabilities(env)) return fail2("not_found");
    if (m !== "POST") return fail2("invalid_request");
    if (!await admittedOwnOrTester(request, env)) return fail2("unauthorized");
    const id = hex3(parse(decodeTurnRequest, await body(request, 128)));
    const meter = usageOn(env) && env.USAGE !== void 0 ? env.USAGE.get(env.USAGE.idFromName("meter")) : void 0;
    let made = 0;
    const record = /* @__PURE__ */ __name(async (outcome, expiresAt) => {
      if (meter === void 0) return;
      made++;
      try {
        await meter.leaseNote(id, outcome, expiresAt);
      } catch {
      }
    }, "record");
    try {
      let known = null;
      if (meter !== void 0) {
        made++;
        try {
          known = await meter.leaseSeen(id);
        } catch {
          known = null;
        }
      }
      if (known === null) {
        if (counted?.state !== "healthy" && counted?.state !== "soft") return fail2("quota", { detail: quotaDetail(3, true) });
        await record("pending", 0);
      } else if (known.outcome === "quota") {
        return fail2("quota", { detail: quotaDetail(3, true) });
      } else if (known.outcome === "expired" || known.outcome === "issued" && known.expires_at <= Math.floor(Date.now() / 1e3)) {
        return fail2("expired");
      }
      const lease = await backend.fetch(new Request(new URL("/lease", url.origin), {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(5e3),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ request_id: id })
      }));
      if (lease.status === 429) {
        await record("quota", 0);
        return fail2("quota", { detail: quotaDetail(3, true) });
      }
      if (lease.status === 410) {
        await record("expired", 0);
        return fail2("expired");
      }
      if (!lease.ok) return fail2("retryable");
      const bytes = await readBody(lease, MEDIA_MAX_REPLY_BYTES);
      const result = bytes === void 0 ? void 0 : parseTurnLease(JSON.parse(new TextDecoder().decode(bytes)), Math.floor(Date.now() / 1e3));
      if (result === void 0) return fail2("retryable");
      await record("issued", result.expires_at);
      return ok(encodeTurnLease(result));
    } catch {
      return fail2("retryable");
    } finally {
      await chargeCalls(env, made);
    }
  }
  if (path === MEDIA_SETTINGS_PATH) {
    const usage2 = env.USAGE;
    const owner = mediaOwnerHash(env.OM_MEDIA_OWNER, admissionHashes(env));
    if (usage2 === void 0 || !usageOn(env) || owner === void 0 || admissionHashes(env).length === 0 || !sfuOn(env) && mediaCapabilities(env) === void 0) return fail2("not_found");
    if (m !== "GET" && m !== "PUT") return fail2("invalid_request");
    if (!await admitted(request, env, [owner])) return fail2("unauthorized");
    const meter = usage2.get(usage2.idFromName("meter"));
    if (m === "PUT") {
      let wanted;
      try {
        wanted = parseMediaSettings(JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(await body(request, 256))));
      } catch {
        wanted = void 0;
      }
      if (wanted === void 0) return fail2("invalid_request");
      await meter.setMediaSettings(wanted);
    }
    return privateJson(mediaSettingsStateBody(await meter.mediaState(mediaBudgetBytes(env))));
  }
  if (path === USAGE_PATH) {
    if (!usageOn(env)) return fail2("not_found");
    if (m !== "GET") return fail2("invalid_request");
    if (admissionHashes(env).length > 0) return await admittedOwn(request, env) !== false ? privateJson(usageDocument(env, counted?.snapshot)) : fail2("unauthorized");
    const admin = bearer(request);
    if (!admin || !wellFormed(admin, 16)) return fail2("unauthorized");
    const r = await queueOf(env, admin).adminCheck(admin);
    return r.ok ? privateJson(usageDocument(env, counted?.snapshot)) : fromReply(r);
  }
  if (path === RELEASE_PATH) {
    if (admissionHashes(env).length === 0) return fail2("not_found");
    if (m !== "GET") return fail2("invalid_request");
    return await admittedOwn(request, env) !== false ? privateJson(releaseBody(version)) : fail2("unauthorized");
  }
  if (path === "/" || path === "/healthz") return m === "GET" ? ok(new TextEncoder().encode("OM reference Home\n"), "text/plain; charset=utf-8") : fail2("invalid_request");
  if (path.startsWith("/v1/sponsorship/")) return guests(request, env, path);
  if (path.startsWith("/v1/review/")) return review(request, env, path);
  if (path === "/review") return reviewOn(env) && m === "GET" ? reviewPage(env.OM_REVIEW_APP ?? "") : fail2("not_found");
  if (path === DEVICES_PATH || path.startsWith(`${DEVICES_PATH}/`)) return devices(request, env, path);
  if (path === "/v1/relay/queues") {
    if (m !== "POST") return fail2("invalid_request");
    const req = parse(decodeQueueCreate, await body(request, 1024));
    const who = await admittedAs(request, env, `q:${hex3(req.receiveCap.slice(0, 16))}`);
    if (who === false) return fail2("unauthorized");
    if (!who.guest && (counted?.level ?? 0) >= 2) return held();
    if (![req.receiveCap, req.depositCap, ...req.adminCap ? [req.adminCap] : []].every((c) => wellFormed(c, 16))) return fail2("invalid_request");
    const prefix = hex3(req.receiveCap.slice(0, 16));
    if (hex3(req.depositCap.slice(0, 16)) !== prefix || req.adminCap && hex3(req.adminCap.slice(0, 16)) !== prefix) return fail2("invalid_request");
    return fromReply(await queueOf(env, req.receiveCap).create(req, who.guest, who.id));
  }
  if (path === "/v1/relay/wake") {
    if (!wakeOn(env)) return fail2("not_found");
    if (m !== "GET" || request.headers.get("upgrade")?.toLowerCase() !== "websocket") return fail2("invalid_request");
    const label = parseWakeProtocols(request.headers.get("sec-websocket-protocol"));
    if (!label) return fail2("invalid_request");
    return env.QUEUES.get(env.QUEUES.idFromName(`q:${hex3(label.queueId)}`)).fetch(request);
  }
  if (path === "/v1/relay/deposit" || path === QUIET_DEPOSIT_PATH) {
    const req = parse(decodeDepositRequest, await body(request, BODY_MAX));
    return fromReply(await queueOf(env, wellFormed(req.cap, 16) ? req.cap : new Uint8Array(16)).deposit(req, path === QUIET_DEPOSIT_PATH));
  }
  if (path === PRESENCE_PATH) {
    if (!wakeOn(env)) return fail2("not_found");
    const req = parse(decodePresenceRequest, await body(request, 1024));
    return fromReply(await queueOf(env, wellFormed(req.cap, 16) ? req.cap : new Uint8Array(16)).presence(req));
  }
  if (path === "/v1/relay/drain") {
    const req = parse(decodeDrainRequest, await body(request, 1024));
    return fromReply(await queueOf(env, wellFormed(req.cap, 16) ? req.cap : new Uint8Array(16)).drain(req));
  }
  if (path === "/v1/relay/ack") {
    const req = parse(decodeAckRequest, await body(request, 8192));
    return fromReply(await queueOf(env, wellFormed(req.cap, 16) ? req.cap : new Uint8Array(16)).ack(req));
  }
  if (path === "/v1/relay/rotate") {
    const req = parse(decodeRotateRequest, await body(request, 1024));
    return fromReply(await queueOf(env, wellFormed(req.cap, 16) ? req.cap : new Uint8Array(16)).rotate(req));
  }
  if (path === "/v1/relay/deposit-capabilities") {
    const admin = bearer(request);
    if (!admin || !wellFormed(admin, 16)) return fail2("unauthorized");
    return fromReply(await queueOf(env, admin).mint(admin, parse(decodeMintRequest, await body(request, 1024))));
  }
  const retireMatch = /^\/v1\/relay\/queues\/([0-9a-f]{32})\/retire$/.exec(path);
  if (retireMatch) {
    if (m !== "POST") return fail2("invalid_request");
    const admin = bearer(request);
    if (!admin || !wellFormed(admin, 16)) return fail2("unauthorized");
    if (hex3(admin.slice(0, 16)) !== retireMatch[1]) return fail2("unauthorized");
    return fromReply(await queueOf(env, admin).retire(admin, parse(decodeQueueRetireRequest, await body(request, 1024))));
  }
  const revokeMatch = /^\/v1\/relay\/deposit-capabilities\/([0-9a-f]{32})$/.exec(path);
  if (revokeMatch) {
    if (m !== "DELETE") return fail2("invalid_request");
    const admin = bearer(request);
    if (!admin || !wellFormed(admin, 16)) return fail2("unauthorized");
    return fromReply(await queueOf(env, admin).revokeDepositCapability(admin, fromHex(revokeMatch[1] ?? "")));
  }
  if (path === "/v1/blobs" || path.startsWith("/v1/blobs/")) {
    const spool = blobsOn(env) ? spoolOf(env) : void 0;
    if (!spool) return fail2("not_found");
    if (path === "/v1/blobs") {
      if (m !== "POST") return fail2("invalid_request");
      if (!await admittedOwnOrTester(request, env)) return fail2("unauthorized");
      const expected = parseBlobDigestHeader(request.headers.get(BLOB_DIGEST_HEADER));
      if (!expected) return fail2("invalid_request");
      const req = parse(decodeBlobPutRequest, await body(request, blobLimitsOf(env).maxBlobBytes + 2048));
      if (!wellFormed(req.cap, 16)) return fail2("invalid_request");
      return fromReply(await spool.put(req, expected));
    }
    const locator = path.slice("/v1/blobs/".length);
    if (!blobLocatorPattern.test(locator)) return fail2("not_found");
    const cap = bearer(request);
    if (!cap) return fail2("unauthorized");
    if (m === "GET") {
      const r = await spool.get(fromHex(locator), cap);
      return r.ok ? ok(r.body, "application/octet-stream") : fromReply(r);
    }
    if (m === "DELETE") return fromReply(await spool.remove(fromHex(locator), cap));
    return fail2("invalid_request");
  }
  if (path === "/v1/pool" || path.startsWith("/v1/pool/")) {
    const spool = poolOn(env) ? spoolOf(env) : void 0;
    if (!spool) return fail2("not_found");
    if (await admittedOwn(request, env) === false) return fail2("unauthorized");
    const json3 = /* @__PURE__ */ __name(async (r) => {
      const got = await r;
      return got.ok ? ok(got.body, "application/json") : fromReply(got);
    }, "json");
    if (path === "/v1/pool") return m === "GET" ? json3(spool.poolList()) : fail2("invalid_request");
    const parts = /^\/v1\/pool\/([0-9a-f]{64})\/(list|piece)(?:\/([0-9a-f]+))?$/.exec(path);
    if (!parts) return fail2("not_found");
    const pool = parts[1] ?? "", kind2 = parts[2] === "list" ? "list" : "piece", id = parts[3];
    if (id === void 0) return m === "GET" ? json3(spool.poolList({ pool, kind: kind2 })) : fail2("invalid_request");
    if (id.length !== (kind2 === "list" ? 32 : 64)) return fail2("not_found");
    const name = { pool, kind: kind2, id };
    if (m === "PUT") return fromReply(await spool.poolPut(name, await body(request, POOL_LIMITS.maxObjectBytes)));
    if (m === "GET") {
      const r = await spool.poolGet(name);
      return r.ok ? ok(r.body, "application/octet-stream") : fromReply(r);
    }
    if (m === "DELETE") return fromReply(await spool.poolRemove(name));
    return fail2("invalid_request");
  }
  if (path.startsWith(`${ROOMS_PATH}/`)) {
    const rooms = roomsOn(env) && env.ROOMS !== void 0 ? env.ROOMS.get(env.ROOMS.idFromName("rooms")) : void 0;
    return rooms === void 0 ? fail2("not_found") : room(request, path, rooms, env);
  }
  if (path.startsWith(`${PUBLICATIONS_PATH}/`)) {
    const mirror = publicationsOn(env) ? mirrorOf(env) : void 0;
    if (!mirror) return fail2("not_found");
    return publication(request, path, mirror, env);
  }
  if (path === WATCH_PATH) {
    const hub = pushOn(env) ? env.PUSH?.get(env.PUSH.idFromName("hub")) : void 0;
    if (!hub) return fail2("not_found");
    if (m !== "PUT") return fail2("invalid_request");
    if (await admittedOwn(request, env) === false) return fail2("unauthorized");
    const raw = await readBody(request, WATCH_LIMITS.maxBodyBytes);
    if (raw === void 0) return fail2("payload_too_large");
    const asked = parseWatchRequest(new TextDecoder().decode(raw));
    if (asked === void 0) return fail2("invalid_request");
    const r = await hub.watch(asked.endpoint, asked.watches, env.OM_PUSH_SUBJECT ?? url.origin);
    return r.ok ? privateJson({ id: r.id, expires_at: r.expiresAt }) : fail2(r.error);
  }
  if (path === PUSH_PATHS.key || path === PUSH_PATHS.subscription) {
    const hub = pushOn(env) ? env.PUSH?.get(env.PUSH.idFromName("hub")) : void 0;
    if (!hub) return fail2("not_found");
    if (path === PUSH_PATHS.key) return m === "GET" ? privateJson({ key: await hub.publicKey() }) : fail2("invalid_request");
    if (m !== "PUT" && m !== "DELETE") return fail2("invalid_request");
    const cap = bearer(request);
    if (!cap || !wellFormed(cap, 16)) return fail2("unauthorized");
    const guest = m === "PUT" && !await admittedOwnOrTester(request, env) ? await admittedGuest(request, env) : void 0;
    if (guest === false) return fail2("unauthorized");
    const raw = await readBody(request, 1024);
    if (raw === void 0) return fail2("payload_too_large");
    const endpoint = parsePushRequest(new TextDecoder().decode(raw));
    const armed = await queueOf(env, cap).pushArm(cap);
    if (!armed.ok) return fromReply(armed);
    if (endpoint === void 0) return fail2("invalid_request");
    const label = hex3(cap.slice(0, 16));
    if (m === "DELETE") {
      await hub.unregister(label, endpoint);
      return ok(new Uint8Array(0));
    }
    const r = await hub.register(label, endpoint, env.OM_PUSH_SUBJECT ?? url.origin, guest);
    return r.ok ? privateJson({ id: r.id, expires_at: r.expiresAt }) : fail2(r.error);
  }
  if (path.startsWith("/v1/recovery/")) {
    const store = recoveryOn(env) ? recoveryOf(env) : void 0;
    if (!store) return fail2("not_found");
    return recovery(request, path, store, env);
  }
  const desc = /^\/v1\/discovery\/descriptors\/([0-9a-f]{32})$/.exec(path);
  if (desc) {
    const stub = env.DESCRIPTORS.get(env.DESCRIPTORS.idFromName(`d:${desc[1] ?? ""}`));
    if (m === "GET") return fromReply(await stub.get());
    const cap = bearer(request);
    if (!cap) return fail2("unauthorized");
    if (m !== "PUT" && m !== "DELETE") return fail2("invalid_request");
    const who = await admittedAs(request, env, `d:${desc[1] ?? ""}`);
    if (who === false) return fail2("unauthorized");
    if (m === "DELETE") return fromReply(await stub.revoke(cap, who.id));
    return fromReply(await stub.put(cap, parse(decodeDescriptorPut, await body(request, LIMITS.maxDescriptorBytes + 1024)), who.id));
  }
  const bundle = /^\/v1\/keys\/bundles\/([0-9a-f]{32})$/.exec(path);
  if (bundle && m === "PUT") {
    const cap = bearer(request);
    if (!cap) return fail2("unauthorized");
    const who = await admittedAs(request, env, `k:${bundle[1] ?? ""}`);
    if (who === false) return fail2("unauthorized");
    const device = fromHex(bundle[1] ?? "");
    return fromReply(await env.KEYS.get(env.KEYS.idFromName(`k:${bundle[1] ?? ""}`)).publish(cap, device, parse(decodeKeyPublish, await body(request, 4 * LIMITS.maxBundleBytes)), who.id));
  }
  const grant = /^\/v1\/keys\/bundles\/([0-9a-f]{32})\/fetch-caps$/.exec(path);
  if (grant) {
    if (m !== "PUT") return fail2("invalid_request");
    const cap = bearer(request);
    if (!cap) return fail2("unauthorized");
    const req = parse(decodeKeyFetchGrant, await body(request, 2048));
    return fromReply(await env.KEYS.get(env.KEYS.idFromName(`k:${grant[1] ?? ""}`)).grantFetch(cap, req.caps));
  }
  const gen = /^\/v1\/keys\/bundles\/([0-9a-f]{32})\/generations\/(\d{1,15})$/.exec(path);
  if (gen) {
    if (m !== "DELETE") return fail2("invalid_request");
    const cap = bearer(request);
    if (!cap) return fail2("unauthorized");
    return fromReply(await env.KEYS.get(env.KEYS.idFromName(`k:${gen[1] ?? ""}`)).revokeGeneration(cap, Number(gen[2])));
  }
  if (path === KEY_FETCH_PATH) {
    const req = parse(decodeKeyFetch, await body(request, 4096));
    const items = [];
    let made = 0;
    try {
      for (const d of req.devices) {
        if (d.length !== 16) return fail2("invalid_request");
        made++;
        const r = await env.KEYS.get(env.KEYS.idFromName(`k:${hex3(d)}`)).fetchItems(req.cap);
        if (!r.ok) return fromReply(r);
        items.push(...decodeKeyFetchResponse(r.body).items);
      }
      return ok(encodeKeyFetchResponse({ items }));
    } finally {
      await chargeCalls(env, made);
    }
  }
  if (path === "/v1/intro/tickets") {
    const cap = bearer(request);
    if (!cap || !wellFormed(cap, 8)) return fail2("unauthorized");
    const who = await admittedAs(request, env, `i:${hex3(cap.slice(0, 8))}`);
    if (who === false) return fail2("unauthorized");
    return fromReply(await introOf(env, cap).issueTickets(cap, parse(decodeIntroTicketRequest, await body(request, 1024)), who.id));
  }
  const ticket = /^\/v1\/intro\/tickets\/([0-9a-f]{32})$/.exec(path);
  if (ticket && m === "DELETE") {
    const cap = bearer(request);
    if (!cap || !wellFormed(cap, 8) || await admittedAs(request, env, `i:${hex3(cap.slice(0, 8))}`) === false) return fail2("unauthorized");
    return fromReply(await introOf(env, cap).revokeTicket(cap, fromHex(ticket[1] ?? "")));
  }
  if (path === "/v1/intro/requests") {
    const b = await body(request, LIMITS.maxTicketPayload + 4096);
    const prefix = ticketPrefix(b);
    if (!prefix) return fail2("invalid_request");
    return fromReply(await env.INTRO.get(env.INTRO.idFromName(`i:${hex3(prefix)}`)).submit(b));
  }
  if (path === "/v1/intro/drain") {
    const req = parse(decodeIntroDrainRequest, await body(request, 1024));
    if (!wellFormed(req.cap, 8)) return fail2("unauthorized");
    return fromReply(await introOf(env, req.cap).drain(req));
  }
  return fail2("not_found");
}
__name(route, "route");
function id32(s) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(s)) return void 0;
  try {
    const b = fromBase64Url(s);
    return b.length === 32 && toBase64Url(b) === s ? b : void 0;
  } catch {
    return void 0;
  }
}
__name(id32, "id32");
var storeCap = /* @__PURE__ */ __name((request) => {
  const c = bearer(request);
  return c !== void 0 && c.length === RECOVERY_CAP_BYTES ? c : void 0;
}, "storeCap");
async function boundedBody(request, payloadMax) {
  const b = await body(request, payloadMax + 64);
  if (b.length > payloadMax + 27) throw new Bad("payload_too_large");
  return b;
}
__name(boundedBody, "boundedBody");
function parseEtag(h) {
  const m = /^"([A-Za-z0-9_-]{43})"$/.exec(h.trim());
  return m?.[1] === void 0 ? void 0 : id32(m[1]);
}
__name(parseEtag, "parseEtag");
function requestIdHeaderOk(request) {
  const h = request.headers.get(REQUEST_ID_HEADER);
  if (h === null) return true;
  try {
    return fromBase64Url(h.trim()).length === 16;
  } catch {
    return false;
  }
}
__name(requestIdHeaderOk, "requestIdHeaderOk");
async function recovery(request, path, store, env) {
  const m = request.method;
  const rec = /^\/v1\/recovery\/records\/([^/]+)$/.exec(path);
  if (rec) {
    const locator = id32(rec[1] ?? "");
    if (!locator) return fail2("not_found");
    if (m === "GET") {
      const cap = storeCap(request);
      if (!cap) return fail2("not_found");
      if (!requestIdHeaderOk(request)) return fail2("invalid_request");
      const r = await store.getRecord(locator, cap);
      return r.ok ? okEtag(r.body.slice(32), toBase64Url(r.body.slice(0, 32))) : fromReply(r);
    }
    if (m === "PUT") {
      const cap = storeCap(request);
      if (!cap) return fail2("unauthorized");
      const inm = request.headers.get("if-none-match");
      const im = request.headers.get("if-match");
      if (inm === null === (im === null)) return fail2("invalid_request");
      let ifMatch;
      if (inm !== null) {
        if (inm.trim() !== "*") return fail2("invalid_request");
        if (await admittedOwn(request, env) === false) return fail2("admission_denied");
      } else {
        ifMatch = parseEtag(im ?? "");
        if (!ifMatch) return fail2("invalid_request");
      }
      const req = parse(decodeRecordPut, await boundedBody(request, RECOVERY_RECORD_MAX_BYTES));
      parse(checkRecordEnvelope, req.envelope);
      const r = await store.putRecord({ locator, writeCap: cap, requestId: req.requestId, envelope: req.envelope, create: inm !== null, ...ifMatch ? { ifMatch } : {} });
      return r.ok ? okEtag(new Uint8Array(0), toBase64Url(r.body)) : fromReply(r);
    }
    if (m === "DELETE") {
      const cap = storeCap(request);
      return cap ? fromReply(await store.deleteRecord(locator, cap)) : fail2("not_found");
    }
    return fail2("invalid_request");
  }
  if (path === "/v1/recovery/requests") {
    if (m !== "POST") return fail2("invalid_request");
    const req = parse(decodeFanout, await boundedBody(request, RECOVERY_SIGNED_OBJECT_MAX_BYTES));
    const shape = parse(checkSignedRequest, req.signed);
    return fromReply(await store.fanout({ ...req, ...shape }));
  }
  if (path === "/v1/recovery/vetoes") {
    if (m !== "POST") return fail2("invalid_request");
    const req = parse(decodeFanout, await boundedBody(request, RECOVERY_SIGNED_OBJECT_MAX_BYTES));
    const shape = parse(checkSignedVeto, req.signed);
    const cap = storeCap(request);
    return fromReply(await store.postVeto({ ...req, ...shape, ...cap === void 0 ? {} : { cap } }));
  }
  const board = /^\/v1\/recovery\/requests\/([^/]+)\/vetoes$/.exec(path);
  if (board) {
    if (m !== "GET") return fail2("invalid_request");
    const digest = id32(board[1] ?? "");
    if (!digest) return fail2("not_found");
    const r = await store.vetoes(digest);
    return r.ok ? ok(r.body) : fromReply(r);
  }
  const inbox = /^\/v1\/recovery\/inbox\/([^/]+?)(\/drain|\/ack)?$/.exec(path);
  if (inbox) {
    const inboxId = id32(inbox[1] ?? "");
    if (!inboxId) return fail2("not_found");
    const sub = inbox[2];
    if (sub === void 0) {
      if (m !== "PUT") return fail2("invalid_request");
      if (await admittedOwn(request, env) === false) return fail2("admission_denied");
      const req2 = parse(decodeInboxRegister, await body(request, 512));
      if (req2.cap.length !== RECOVERY_CAP_BYTES) return fail2("invalid_request");
      return fromReply(await store.registerInbox(inboxId, req2.cap, req2.requestId));
    }
    if (m !== "POST") return fail2("invalid_request");
    if (sub === "/drain") {
      const req2 = parse(decodeInboxDrain, await body(request, 512));
      return req2.cap.length === RECOVERY_CAP_BYTES ? fromReply(await store.drain(inboxId, req2.cap, req2.pageSize)) : fail2("unauthorized");
    }
    const req = parse(decodeInboxAck, await body(request, 2048));
    return req.cap.length === RECOVERY_CAP_BYTES ? fromReply(await store.ack(inboxId, req.cap, req.itemIds)) : fail2("unauthorized");
  }
  return fail2("not_found");
}
__name(recovery, "recovery");
var ROOM_REGISTER_BODY_MAX = 16384;
async function room(request, path, rooms, env) {
  const m = request.method;
  const at = parseRoomPath(path);
  if (!at) return fail2("not_found");
  if (at.op === "wake") {
    if (m !== "GET" || request.headers.get("upgrade")?.toLowerCase() !== "websocket" || request.headers.get("sec-websocket-protocol")?.trim() !== ROOM_SUBPROTOCOL) return fail2("invalid_request");
    return rooms.fetch(new Request(new URL(`/${toBase64Url(at.id)}`, request.url), request));
  }
  const cap = bearer(request);
  if (cap?.length !== ROOM_CAP_BYTES) return fail2("unauthorized");
  switch (at.op) {
    case "room":
      if (m === "PUT") {
        if (await admittedOwn(request, env) === false) return fail2("unauthorized");
        return fromReply(await rooms.create(at.id, cap));
      }
      return m === "DELETE" ? fromReply(await rooms.remove(at.id, cap)) : fail2("invalid_request");
    case "devices":
      return m === "POST" ? fromReply(await rooms.register(at.id, cap, parse(decodeRoomRegister, await body(request, ROOM_REGISTER_BODY_MAX)))) : fail2("invalid_request");
    case "revoke":
      return m === "POST" ? fromReply(await rooms.revoke(at.id, cap, parse(decodeRoomRevoke, await body(request, 2048)))) : fail2("invalid_request");
    case "registration":
      return m === "POST" ? fromReply(await rooms.rotate(at.id, cap, parse(decodeRoomRotate, await body(request, 64)))) : fail2("invalid_request");
    case "items":
      return m === "POST" ? fromReply(await rooms.append(at.id, cap, await body(request, ROOM_ITEM_MAX_BYTES))) : fail2("invalid_request");
    case "read":
      return m === "GET" ? fromReply(await rooms.read(at.id, cap, at.after ?? 0)) : fail2("invalid_request");
    case "doorbell": {
      if (m === "DELETE") return fromReply(await rooms.unbell(at.id, cap));
      if (m !== "PUT") return fail2("invalid_request");
      const bell = parse(decodeRoomBell, await body(request, 512));
      const route2 = bellRoute(bell.relayUri, request.url);
      return route2 === void 0 ? fail2("invalid_request") : fromReply(await rooms.bell(at.id, cap, bell.relayUri, bell.cap, route2 === "local"));
    }
    default:
      return fail2("not_found");
  }
}
__name(room, "room");
function bellRoute(relayUri, own) {
  let u;
  try {
    u = new URL(relayUri);
  } catch {
    return void 0;
  }
  if (u.username !== "" || u.password !== "" || u.search !== "" || u.hash !== "" || !u.pathname.endsWith("/")) return void 0;
  if (u.origin === new URL(own).origin) return "local";
  return u.protocol === "https:" ? "remote" : void 0;
}
__name(bellRoute, "bellRoute");
async function publication(request, path, mirror, env) {
  const m = request.method;
  const follower = parseFollowerPath(path);
  if (follower) return followers(request, follower, mirror, env);
  const at = parsePublicationPath(path);
  if (!at) return fail2("not_found");
  if (m === "GET") {
    if (!("page" in at)) return fail2("invalid_request");
    const r2 = await mirror.get(at.id, at.log, at.page);
    if (!r2.ok) return fromReply(r2);
    const etag = toBase64Url(await sha256(r2.body));
    return request.headers.get("if-none-match")?.trim() === `"${etag}"` ? notModified(etag) : okEtag(r2.body, etag, PUBLICATION_PAGE_TYPE);
  }
  if (m !== ("page" in at ? "PUT" : "DELETE")) return fail2("invalid_request");
  const cap = bearer(request);
  if (await admittedOwn(request, env) === false || cap?.length !== PUBLICATION_CAP_BYTES) return fail2("unauthorized");
  if (!("page" in at)) return fromReply(at.log === void 0 ? await mirror.remove(at.id, cap) : await mirror.removeLog(at.id, at.log, cap));
  const page2 = await body(request, PUBLICATION_PAGE_MAX_BYTES);
  if (page2.length === 0) return fail2("invalid_request");
  const r = await mirror.put(at.id, at.log, at.page, cap, page2);
  return r.ok ? okEtag(new Uint8Array(0), toBase64Url(r.body)) : fromReply(r);
}
__name(publication, "publication");
async function followers(request, at, mirror, env) {
  const m = request.method;
  if (at.follower === void 0) {
    if (m !== "GET") return fail2("invalid_request");
    const cap = bearer(request);
    if (await admittedOwn(request, env) === false || cap?.length !== PUBLICATION_CAP_BYTES) return fail2("unauthorized");
    const r = await mirror.followers(at.id, cap);
    return r.ok ? privateJson(JSON.parse(new TextDecoder().decode(r.body))) : fromReply(r);
  }
  if (m === "DELETE") return fromReply(await mirror.unfollow(at.id, at.follower));
  if (m !== "PUT") return fail2("invalid_request");
  const sealed = await readBody(request, FOLLOWER_SEALED_MAX_BYTES);
  return sealed === void 0 ? fail2("payload_too_large") : fromReply(await mirror.follow(at.id, at.follower, sealed));
}
__name(followers, "followers");
function ticketPrefix(b) {
  try {
    const o = new Obj(decode(b));
    o.uint(0);
    o.uint(1);
    return o.bytes(2, 16, 16).slice(0, 8);
  } catch {
    return void 0;
  }
}
__name(ticketPrefix, "ticketPrefix");
var index_default = {
  async fetch(request, env) {
    try {
      return await route(request, env, await count(request, env));
    } catch (e) {
      if (e instanceof Bad) return fail2(e.code);
      if (e instanceof HomeError) return fail2(e.errorName);
      return fail2("retryable", { retryAfterSeconds: 2 });
    }
  }
};
export {
  BlobSpool,
  DescriptorStore,
  GuestRegistry,
  IntroGate,
  KeyPool,
  MailboxQueue,
  PublicationMirror,
  PushHub,
  RecoveryStore,
  RoomFanout,
  SfuRoom,
  UsageMeter,
  index_default as default
};
//# sourceMappingURL=index.js.map
