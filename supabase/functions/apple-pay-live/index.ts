// src/domain/nativeCaptureTest.ts
var PROD_NATIVE_TEST_ALIAS = "NekoPocket Test";
var PROD_NATIVE_TEST_MERCHANT = "NEKOPOCKET SYNTHETIC TEST";
var PROD_NATIVE_TEST_PAYLOAD = Object.freeze({
  version: 1,
  requestId: "neko-prod-synthetic-test-v1",
  merchant: PROD_NATIVE_TEST_MERCHANT,
  accountAlias: PROD_NATIVE_TEST_ALIAS,
  amount: "15.00",
  currency: "MYR",
  timestamp: "2027-01-01T11:30:00+08:00"
});
function isProductionTestPayload(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const value = input;
  const expected = Object.entries(PROD_NATIVE_TEST_PAYLOAD);
  return Object.keys(value).length === expected.length && expected.every(([key, v]) => value[key] === v);
}

// src/domain/enums.ts
var CURRENCIES = [
  { code: "MYR", name: "Malaysian Ringgit", symbol: "RM" },
  { code: "SGD", name: "Singapore Dollar", symbol: "S$" },
  { code: "USD", name: "US Dollar", symbol: "$" },
  { code: "EUR", name: "Euro", symbol: "\u20AC" },
  { code: "GBP", name: "British Pound", symbol: "\xA3" },
  { code: "JPY", name: "Japanese Yen", symbol: "\xA5" },
  { code: "AUD", name: "Australian Dollar", symbol: "A$" },
  { code: "CAD", name: "Canadian Dollar", symbol: "C$" },
  { code: "HKD", name: "HK Dollar", symbol: "HK$" },
  { code: "CNY", name: "Chinese Yuan", symbol: "\xA5" },
  { code: "IDR", name: "Indonesian Rupiah", symbol: "Rp" },
  { code: "THB", name: "Thai Baht", symbol: "\u0E3F" },
  { code: "PHP", name: "Philippine Peso", symbol: "\u20B1" },
  { code: "VND", name: "Vietnamese Dong", symbol: "\u20AB" },
  { code: "INR", name: "Indian Rupee", symbol: "\u20B9" },
  { code: "KRW", name: "South Korean Won", symbol: "\u20A9" },
  { code: "CHF", name: "Swiss Franc", symbol: "Fr" }
];

// src/domain/expenseCapture.ts
var MAX_CAPTURE_BYTES = 262144;
var MAX_BATCH_EVENTS = 500;
var MAX_AMOUNT_MINOR = 1e10;
var supportedCurrencies = new Set(CURRENCIES.map((c) => c.code));
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function hasOnlyKeys(value, keys) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}
function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function cleanText(value, limit) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);
}
function hasCardNumber(value) {
  return /\d{13,19}/.test(value.replace(/[ -]/g, ""));
}
var captureKey = (event) => event.source + ":" + event.sourceEventId.toLowerCase();
function equivalent(a, b) {
  return captureKey(a) === captureKey(b) && a.accountAlias === b.accountAlias && a.amountMinor === b.amountMinor && a.currency === b.currency && a.capturedAt === b.capturedAt && a.merchant === b.merchant;
}
function parseCaptureFile(text) {
  if (text.length > MAX_CAPTURE_BYTES || new TextEncoder().encode(text).byteLength > MAX_CAPTURE_BYTES) {
    throw new Error("Capture file too large.");
  }
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error("Invalid capture JSON.");
  }
  if (!record(input) || !hasOnlyKeys(input, ["version", "events"]) || input.version !== 1 || !Array.isArray(input.events) || input.events.length === 0 || input.events.length > MAX_BATCH_EVENTS) {
    throw new Error("Unsupported capture format. Use a version 1 file with 1\u2013500 events.");
  }
  const unique = /* @__PURE__ */ new Map();
  for (const raw of input.events) {
    if (!record(raw) || !hasOnlyKeys(raw, ["source", "sourceEventId", "accountAlias", "amountMinor", "currency", "capturedAt", "merchant"]) || raw.source !== "apple-pay" || typeof raw.sourceEventId !== "string" || !uuid.test(raw.sourceEventId) || !cleanText(raw.accountAlias, 60) || hasCardNumber(raw.accountAlias) || !cleanText(raw.merchant, 160) || hasCardNumber(raw.merchant) || typeof raw.amountMinor !== "number" || !Number.isSafeInteger(raw.amountMinor) || raw.amountMinor <= 0 || raw.amountMinor > MAX_AMOUNT_MINOR || typeof raw.currency !== "string" || !supportedCurrencies.has(raw.currency) || typeof raw.capturedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.capturedAt) || !Number.isFinite(Date.parse(raw.capturedAt)) || new Date(raw.capturedAt).toISOString() !== raw.capturedAt) {
      throw new Error("Capture contains an invalid or unsupported event. No events were imported.");
    }
    const event = {
      source: "apple-pay",
      sourceEventId: raw.sourceEventId.toLowerCase(),
      accountAlias: raw.accountAlias.trim(),
      amountMinor: raw.amountMinor,
      currency: raw.currency,
      capturedAt: raw.capturedAt,
      merchant: raw.merchant.trim()
    };
    const key = captureKey(event);
    const prior = unique.get(key);
    if (prior && !equivalent(prior, event)) throw new Error("Conflicting capture identifiers. No events were imported.");
    unique.set(key, event);
  }
  return [...unique.values()];
}

// prototypes/apple-pay/native-capture.ts
var enc = new TextEncoder();
var dec = new TextDecoder("utf-8", { fatal: true });
var hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
var base64 = (b) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
var REQUEST = /^[a-zA-Z0-9_-]{16,96}$/;
var currencies = new Set(CURRENCIES.map((c) => c.code));
var MAX_BODY = 4096;
var exact = (x, ks) => !!x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === ks.length && ks.every((k) => Object.prototype.hasOwnProperty.call(x, k));
var CaptureFault = class extends Error {
  constructor(status) {
    super("Capture rejected");
    this.status = status;
  }
};
async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value))));
}
async function fingerprint(key, v) {
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(v))));
}
async function eventId(device, requestId) {
  const hash = await digest(device + ":" + requestId);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
function validateEvent(x) {
  return parseCaptureFile(JSON.stringify({ version: 1, events: [x] }))[0];
}
function parseTimestamp(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(s)) throw new CaptureFault(400);
  const date = new Date(s);
  const localDay = /* @__PURE__ */ new Date(s.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(localDay.getTime()) || localDay.toISOString().slice(0, 10) !== s.slice(0, 10) || Number(s.slice(11, 13)) > 23 || Number(s.slice(14, 16)) > 59 || Number(s.slice(17, 19)) > 59) throw new CaptureFault(400);
  return date.toISOString();
}
async function normalize(device, x) {
  if (!exact(x, ["version", "requestId", "merchant", "accountAlias", "amount", "currency", "timestamp"]) || x.version !== 1 || typeof x.requestId !== "string" || !REQUEST.test(x.requestId) || typeof x.currency !== "string" || !currencies.has(x.currency) || typeof x.amount !== "string" || x.amount.length > 24) throw new CaptureFault(400);
  const digits = new Intl.NumberFormat("en", { style: "currency", currency: x.currency }).resolvedOptions().maximumFractionDigits ?? 2;
  if (!(digits === 0 ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/).test(x.amount)) throw new CaptureFault(400);
  const [major, minor = ""] = x.amount.split(".");
  const amountMinor = Number(major) * 10 ** digits + Number(minor.padEnd(digits, "0"));
  try {
    return { requestId: x.requestId, event: validateEvent({ source: "apple-pay", sourceEventId: await eventId(device, x.requestId), accountAlias: x.accountAlias, amountMinor, currency: x.currency, capturedAt: parseTimestamp(x.timestamp), merchant: x.merchant }) };
  } catch {
    throw new CaptureFault(400);
  }
}
var aad = (deviceId, id) => enc.encode(`neko-native-capture-v1:${deviceId}:${id}`);
async function seal(key, deviceId, event) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try {
    const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
    const [wrapped, cipher] = await Promise.all([crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, raw), crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(deviceId, event.sourceEventId), tagLength: 128 }, aes, enc.encode(JSON.stringify(event)))]);
    return { version: 1, deviceId, eventId: event.sourceEventId, wrappedKey: base64(new Uint8Array(wrapped)), iv: base64(iv), ciphertext: base64(new Uint8Array(cipher)) };
  } finally {
    raw.fill(0);
  }
}
async function boundedBody(req) {
  if (!req.body) throw new CaptureFault(400);
  const reader = req.body.getReader();
  let length = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY) {
        await reader.cancel();
        throw new CaptureFault(413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const b = new Uint8Array(length);
  let cursor = 0;
  for (const c of chunks) {
    b.set(c, cursor);
    cursor += c.byteLength;
  }
  try {
    return JSON.parse(dec.decode(b));
  } catch {
    throw new CaptureFault(400);
  } finally {
    b.fill(0);
  }
}
var reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// prototypes/apple-pay/native-persistent-handler.ts
var UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
var TOKEN = /^[a-f0-9]{64}$/;
function nativeCapturePrefix(namespace) {
  return namespace === "live" ? "neko_native_live" : "neko_native_capture";
}
function makePersistentIngest({ repository, fingerprintKey, enabled: enabled2, productionTestOnly = false, live = false }) {
  return async (req) => {
    try {
      if (!enabled2 || live && productionTestOnly) return reply(503, { error: "capture_unavailable" });
      if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
      const device = req.headers.get("x-neko-device") ?? "";
      const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") ?? "");
      if (!m || !UUID.test(device) || !TOKEN.test(m[1])) throw new CaptureFault(401);
      const hash = await digest(m[1]);
      const binding = await repository.lookup(device);
      if (!binding || binding.device_id !== device || binding.revoked_at || binding.credential_hash !== hash) throw new CaptureFault(401);
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) throw new CaptureFault(400);
      const raw = await boundedBody(req);
      if (productionTestOnly && !isProductionTestPayload(raw)) throw new CaptureFault(400);
      const { event, requestId } = await normalize(device, raw);
      if (live && (event.accountAlias.toLowerCase() === PROD_NATIVE_TEST_ALIAS.toLowerCase() || event.merchant.toLowerCase() === PROD_NATIVE_TEST_MERCHANT.toLowerCase() || requestId === PROD_NATIVE_TEST_PAYLOAD.requestId || requestId === "native-synthetic-test-20270101-0001")) throw new CaptureFault(400);
      if (await fingerprint(fingerprintKey, device + ":" + event.accountAlias) !== binding.alias_fingerprint) throw new CaptureFault(400);
      const key = await crypto.subtle.importKey("jwk", binding.public_key, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
      if (key.algorithm.modulusLength < 2048) throw new CaptureFault(400);
      const envelope = await seal(key, device, event);
      const result = await repository.enqueue({ device, credentialHash: hash, eventId: event.sourceEventId, fingerprint: await fingerprint(fingerprintKey, device + ":" + JSON.stringify(event)), envelope });
      switch (result) {
        case "queued":
          return reply(202, { status: "queued" });
        case "replay":
          return reply(200, { status: "replay" });
        case "unauthorized":
          throw new CaptureFault(401);
        case "conflict":
          throw new CaptureFault(409);
        case "capacity":
          throw new CaptureFault(429);
        default:
          throw Error("Storage operation failed");
      }
    } catch (e) {
      return reply(e instanceof CaptureFault ? e.status : 500, { error: "capture_rejected" });
    }
  };
}
function supabasePersistentRepository(projectUrl, serviceKey, fetcher = fetch, namespace = "test") {
  const prefix = nativeCapturePrefix(namespace);
  const url2 = new URL(projectUrl);
  if (url2.protocol !== "https:" || url2.pathname !== "/" || url2.search || url2.hash || url2.username || url2.password) throw Error("Invalid backend URL");
  if (!serviceKey) throw Error("Missing backend key");
  const headers = { "apikey": serviceKey, "authorization": "Bearer " + serviceKey, "content-type": "application/json" };
  return { async lookup(device) {
    if (!UUID.test(device)) return null;
    const res = await fetcher(`${url2.origin}/rest/v1/${prefix}_devices?device_id=eq.${device}&select=device_id,owner_id,credential_hash,alias_fingerprint,public_key,revoked_at&limit=1`, { method: "GET", headers, cache: "no-store", redirect: "error" });
    if (!res.ok) throw Error("Storage unavailable");
    const rows = await res.json();
    return rows.length === 1 ? rows[0] : null;
  }, async enqueue(x) {
    const res = await fetcher(`${url2.origin}/rest/v1/rpc/${prefix}_enqueue`, { method: "POST", headers, cache: "no-store", redirect: "error", body: JSON.stringify({ p_device: x.device, p_token_hash: x.credentialHash, p_event: x.eventId, p_fingerprint: x.fingerprint, p_envelope: x.envelope }) });
    if (!res.ok) throw Error("Storage unavailable");
    return await res.json();
  } };
}

// prototypes/apple-pay/native-owner-handler.ts
var UUID2 = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
var TOKEN2 = /^[a-f0-9]{64}$/;
var exact2 = (v, keys) => !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(v, k));
async function sanitizePublicKey(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("Bad key");
  const x = raw;
  if (Object.keys(x).some((k) => !["kty", "n", "e", "ext", "alg", "key_ops"].includes(k)) || x.kty !== "RSA" || typeof x.n !== "string" || x.n.length < 342 || x.n.length > 700 || x.e !== "AQAB") throw Error("Bad key");
  const jwk = { kty: "RSA", n: x.n, e: x.e, alg: "RSA-OAEP-256", ext: true, key_ops: ["encrypt"] };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const bits = key.algorithm.modulusLength;
  if (bits < 2048 || bits > 4096) throw Error("Bad key");
  return jwk;
}
function makeOwnerCaptureHandler({ repo, verifyOwner, fingerprintKey, enabled: enabled2, origin: origin2, productionTestOnly = false, live = false }) {
  return async (req) => {
    const headers = { "access-control-allow-origin": origin2, "vary": "Origin", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, apikey, content-type", "cache-control": "no-store" };
    const send = (code, content) => new Response(JSON.stringify(content), { status: code, headers: { ...headers, "content-type": "application/json" } });
    if (!enabled2 || live && productionTestOnly) return send(503, { error: "capture_unavailable" });
    if (req.headers.get("origin") !== origin2) return reply(403, { error: "denied" });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return send(405, { error: "invalid_method" });
    try {
      const owner = await verifyOwner(req.headers.get("authorization") ?? "");
      if (!owner || !UUID2.test(owner)) return send(401, { error: "denied" });
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") ?? "")) return send(400, { error: "invalid_request" });
      const path = new URL(req.url).pathname.split("/").pop();
      const body = await boundedBody(req);
      if (path === "pair") {
        if (!exact2(body, ["deviceId", "writeToken", "publicKey", "accountAlias", "consent"]) || body.consent !== (live ? "live-transient-https-v1" : "transient-https-v1") || typeof body.deviceId !== "string" || !UUID2.test(body.deviceId) || typeof body.writeToken !== "string" || !TOKEN2.test(body.writeToken) || typeof body.accountAlias !== "string" || !body.accountAlias.trim() || body.accountAlias.length > 60 || /[\x00-\x1f\x7f]/.test(body.accountAlias) || /\d{13,19}/.test(body.accountAlias.replace(/[ -]/g, ""))) return send(400, { error: "invalid_request" });
        if (productionTestOnly && body.accountAlias !== PROD_NATIVE_TEST_ALIAS || live && body.accountAlias.trim().toLowerCase() === PROD_NATIVE_TEST_ALIAS.toLowerCase()) return send(400, { error: "invalid_request" });
        let jwk;
        try {
          jwk = await sanitizePublicKey(body.publicKey);
        } catch {
          return send(400, { error: "invalid_request" });
        }
        await repo.register({ device_id: body.deviceId, owner_id: owner, credential_hash: await digest(body.writeToken), alias_fingerprint: await fingerprint(fingerprintKey, body.deviceId + ":" + body.accountAlias.trim()), public_key: jwk });
        return send(201, { status: "paired" });
      }
      if (path === "pull" && exact2(body, [])) return send(200, { envelopes: await repo.pull(owner) });
      if (path === "ack" && exact2(body, ["deviceId", "eventIds"]) && typeof body.deviceId === "string" && UUID2.test(body.deviceId) && Array.isArray(body.eventIds) && body.eventIds.length <= 500 && body.eventIds.every((x) => typeof x === "string" && UUID2.test(x))) return send(200, { acknowledged: await repo.ack(owner, body.deviceId, body.eventIds) });
      if (path === "revoke" && exact2(body, ["deviceId"]) && typeof body.deviceId === "string" && UUID2.test(body.deviceId)) return send(200, { revoked: await repo.revoke(owner, body.deviceId) });
      return send(400, { error: "invalid_request" });
    } catch {
      return send(400, { error: "capture_rejected" });
    }
  };
}
function supabaseOwnerVerifier(projectUrl, publishableKey, fetcher = fetch) {
  const origin2 = new URL(projectUrl);
  if (origin2.protocol !== "https:" || origin2.pathname !== "/" || origin2.search || origin2.hash || !publishableKey) throw Error("Invalid auth configuration");
  return async (authorization) => {
    if (!/^Bearer [A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+$/.test(authorization)) return null;
    const res = await fetcher(origin2.origin + "/auth/v1/user", { method: "GET", headers: { apikey: publishableKey, authorization }, cache: "no-store", redirect: "error" });
    if (!res.ok) return null;
    const u = await res.json();
    return typeof u.id === "string" && UUID2.test(u.id) && u.is_anonymous !== true ? u.id : null;
  };
}
function supabaseOwnerRepository(projectUrl, serviceKey, fetcher = fetch, namespace = "test") {
  const prefix = nativeCapturePrefix(namespace);
  const u = new URL(projectUrl);
  if (u.protocol !== "https:" || u.pathname !== "/" || u.search || u.hash || u.username || u.password || !serviceKey) throw Error("Bad repository configuration");
  const headers = { apikey: serviceKey, authorization: "Bearer " + serviceKey, "content-type": "application/json" };
  const call = async (path, method, body) => {
    const res = await fetcher(u.origin + "/rest/v1/" + path, { method, headers: { ...headers, prefer: "return=representation" }, cache: "no-store", redirect: "error", ...body === void 0 ? {} : { body: JSON.stringify(body) } });
    if (!res.ok) throw Error("Storage unavailable");
    return res;
  };
  const checkOwner = (owner) => {
    if (!UUID2.test(owner)) throw Error("Invalid owner");
  };
  return { async register(binding) {
    checkOwner(binding.owner_id);
    if (!UUID2.test(binding.device_id)) throw Error("Invalid device");
    await call(`${prefix}_devices`, "POST", binding);
  }, async pull(owner) {
    checkOwner(owner);
    const response = await call(`${prefix}_receipts?select=envelope,${prefix}_devices!inner(owner_id)&${prefix}_devices.owner_id=eq.${owner}&envelope=not.is.null&order=created_at.asc&limit=500`, "GET");
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.some((r) => r[`${prefix}_devices`]?.owner_id !== owner)) throw Error("Owner scope mismatch");
    return rows.map((r) => r.envelope);
  }, async ack(owner, device, eventIds) {
    checkOwner(owner);
    if (!UUID2.test(device) || eventIds.length > 500 || eventIds.some((x) => !UUID2.test(x))) throw Error("Invalid receipt");
    const res = await call(`rpc/${prefix}_ack`, "POST", { p_owner: owner, p_device: device, p_events: eventIds });
    return Number(await res.json());
  }, async revoke(owner, device) {
    checkOwner(owner);
    if (!UUID2.test(device)) throw Error("Invalid device");
    const res = await call(`${prefix}_devices?owner_id=eq.${owner}&device_id=eq.${device}&revoked_at=is.null`, "PATCH", { revoked_at: (/* @__PURE__ */ new Date()).toISOString() });
    const rows = await res.json();
    return Array.isArray(rows) && rows.length === 1 && rows[0].owner_id === owner && rows[0].device_id === device;
  } };
}
function supabaseProductionTestOwnerVerifier(projectUrl, serviceKey, verify, fetcher = fetch) {
  const target = new URL(projectUrl);
  if (target.protocol !== "https:" || target.pathname !== "/" || target.search || target.hash || !serviceKey) throw Error("Invalid pilot policy");
  return async (authorization) => {
    const owner = await verify(authorization);
    if (!owner || !UUID2.test(owner)) return null;
    const response = await fetcher(target.origin + "/rest/v1/omniflow_admins?user_id=eq." + owner + "&select=user_id&limit=1", { headers: { apikey: serviceKey, authorization: "Bearer " + serviceKey }, cache: "no-store", redirect: "error" });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length === 1 && rows[0]?.user_id === owner ? owner : null;
  };
}

// src/domain/nativeLiveRollout.ts
var STAGING = "https://xhrggxsbugsjglsyqngx.supabase.co";
var PRODUCTION = "https://tewaulkfcrakeyedxunj.supabase.co";
function nativeLiveRollout(project2, enabled2, adminPilot, general) {
  if (!enabled2) return "disabled";
  if (project2 === STAGING) return "general";
  if (project2 !== PRODUCTION || adminPilot === general) return "disabled";
  return adminPilot ? "admin-pilot" : "general";
}

// prototypes/apple-pay/native-live-edge-entry.ts
var targets = { "https://xhrggxsbugsjglsyqngx.supabase.co": "https://nekopocket-staging.pages.dev", "https://tewaulkfcrakeyedxunj.supabase.co": "https://nekopocket.pages.dev" };
var url = Deno.env.get("SUPABASE_URL") ?? "";
var project = url.replace(/\/$/, "");
var service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
var publishable = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
var secret = Deno.env.get("NEKO_NATIVE_CAPTURE_LIVE_FINGERPRINT_KEY") ?? "";
var origin = targets[project];
var rollout = nativeLiveRollout(project, Deno.env.get("NEKO_NATIVE_CAPTURE_LIVE_ENABLED") === "true", Deno.env.get("NEKO_NATIVE_CAPTURE_LIVE_ADMIN_PILOT") === "true", Deno.env.get("NEKO_NATIVE_CAPTURE_LIVE_GENERAL") === "true");
var enabled = !!origin && rollout !== "disabled" && !!service && !!publishable && /^[a-f0-9]{64}$/.test(secret);
if (!enabled) {
  Deno.serve(() => reply(503, { error: "capture_unavailable" }));
} else {
  const bytes = Uint8Array.from(secret.match(/../g), (h) => parseInt(h, 16));
  const fingerprintKey = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  bytes.fill(0);
  const ingest = makePersistentIngest({ repository: supabasePersistentRepository(url, service, fetch, "live"), fingerprintKey, enabled: true, live: true });
  const verify = supabaseOwnerVerifier(url, publishable);
  const verifyOwner = rollout === "admin-pilot" ? supabaseProductionTestOwnerVerifier(url, service, verify) : verify;
  const owner = makeOwnerCaptureHandler({ repo: supabaseOwnerRepository(url, service, fetch, "live"), verifyOwner, fingerprintKey, enabled: true, origin, live: true });
  Deno.serve((request) => {
    const route = new URL(request.url).pathname.split("/").pop();
    if (route === "ingest") return ingest(request);
    if (["pair", "pull", "ack", "revoke"].includes(route ?? "")) return owner(request);
    return reply(404, { error: "not_found" });
  });
}
