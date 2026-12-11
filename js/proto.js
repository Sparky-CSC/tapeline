/*
 * The laser measure's Bluetooth protocol, for the browser.
 *
 * Ported from Tapeline's laser-core module, which is adapted from Zamer
 * (https://github.com/yelloduxx/zamer), Copyright the Zamer authors, licensed under the
 * Apache License 2.0 (see THIRD_PARTY.md). Changes: rewritten in JavaScript for Web Bluetooth,
 * AES written out so CCM works without a crypto library.
 *
 * Xiaomi "standard auth": registration makes a 12-byte pairing token from an ECDH exchange, and
 * login turns that token into session keys on every connection. Everything happens between the
 * browser and the measure. No account or server.
 */

// ---------- bytes ----------

export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const spacedHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

export function unhex(s) {
  const clean = String(s).replace(/[\s:-]/g, '');
  if (clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error('not hex');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const utf8 = (s) => new TextEncoder().encode(s);
const printable = (b) => String.fromCharCode(...Array.from(b).filter((c) => c >= 0x20 && c <= 0x7e));

// ---------- AES-128 (encrypt only, which is all CCM needs) ----------

const SBOX = (() => {
  const s = new Uint8Array(256);
  const rotl = (x, k) => ((x << k) | (x >>> (8 - k))) & 0xff;
  let p = 1, q = 1;
  do {
    p = (p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
    if (q & 0x80) q ^= 0x09;
    s[p] = (q ^ rotl(q, 1) ^ rotl(q, 2) ^ rotl(q, 3) ^ rotl(q, 4) ^ 0x63) & 0xff;
  } while (p !== 1);
  s[0] = 0x63;
  return s;
})();

const xt = (a) => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;

function expandKey(key) {
  const w = new Uint8Array(176);
  w.set(key);
  let rcon = 1;
  for (let i = 16; i < 176; i += 4) {
    let t = [w[i - 4], w[i - 3], w[i - 2], w[i - 1]];
    if (i % 16 === 0) {
      t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
      rcon = xt(rcon);
    }
    for (let j = 0; j < 4; j++) w[i + j] = w[i - 16 + j] ^ t[j];
  }
  return w;
}

export function aesEncryptBlock(roundKeys, block) {
  const s = Uint8Array.from(block);
  const addRound = (r) => { for (let i = 0; i < 16; i++) s[i] ^= roundKeys[r * 16 + i]; };
  addRound(0);
  for (let r = 1; r <= 10; r++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
    const t = Uint8Array.from(s);
    for (let c = 0; c < 4; c++) for (let row = 1; row < 4; row++) s[c * 4 + row] = t[((c + row) % 4) * 4 + row];
    if (r < 10) {
      for (let c = 0; c < 4; c++) {
        const a0 = s[c * 4], a1 = s[c * 4 + 1], a2 = s[c * 4 + 2], a3 = s[c * 4 + 3];
        s[c * 4] = xt(a0) ^ xt(a1) ^ a1 ^ a2 ^ a3;
        s[c * 4 + 1] = a0 ^ xt(a1) ^ xt(a2) ^ a2 ^ a3;
        s[c * 4 + 2] = a0 ^ a1 ^ xt(a2) ^ xt(a3) ^ a3;
        s[c * 4 + 3] = xt(a0) ^ a0 ^ a1 ^ a2 ^ xt(a3);
      }
    }
    addRound(r);
  }
  return s;
}

// ---------- AES-CCM, 12-byte nonce, RFC 3610 ----------

const NONCE = 12;
const L_FLAGS = 16 - 1 - NONCE - 1; // = 2

function counterBlock(nonce, i) {
  const b = new Uint8Array(16);
  b[0] = L_FLAGS;
  b.set(nonce.subarray(0, NONCE), 1);
  b[13] = (i >> 16) & 0xff; b[14] = (i >> 8) & 0xff; b[15] = i & 0xff;
  return b;
}

function ctr(rk, nonce, data) {
  const out = new Uint8Array(data.length);
  for (let pos = 0, block = 1; pos < data.length; pos += 16, block++) {
    const ks = aesEncryptBlock(rk, counterBlock(nonce, block));
    for (let i = 0; i < 16 && pos + i < data.length; i++) out[pos + i] = data[pos + i] ^ ks[i];
  }
  return out;
}

const pad16 = (d) => { const o = new Uint8Array(Math.ceil(d.length / 16) * 16); o.set(d); return o; };

function cbcMac(rk, nonce, msg, aad, tagLen) {
  const b0 = new Uint8Array(16);
  b0[0] = (aad.length ? 0x40 : 0) | (((tagLen - 2) / 2) << 3) | L_FLAGS;
  b0.set(nonce.subarray(0, NONCE), 1);
  b0[13] = (msg.length >> 16) & 0xff; b0[14] = (msg.length >> 8) & 0xff; b0[15] = msg.length & 0xff;
  const parts = [b0];
  if (aad.length) parts.push(pad16(concat(new Uint8Array([aad.length >> 8, aad.length & 0xff]), aad)));
  if (msg.length) parts.push(pad16(msg));
  const all = concat(...parts);
  let x = new Uint8Array(16);
  for (let i = 0; i < all.length; i += 16) {
    const y = new Uint8Array(16);
    for (let k = 0; k < 16; k++) y[k] = x[k] ^ all[i + k];
    x = aesEncryptBlock(rk, y);
  }
  return x.subarray(0, tagLen);
}

export function ccmEncrypt(key, nonce, plaintext, aad = new Uint8Array(0), tagLen = 4) {
  const rk = expandKey(key);
  const tag = cbcMac(rk, nonce, plaintext, aad, tagLen);
  const s0 = aesEncryptBlock(rk, counterBlock(nonce, 0));
  const encTag = tag.map((t, i) => t ^ s0[i]);
  return concat(ctr(rk, nonce, plaintext), encTag);
}

export function ccmDecrypt(key, nonce, data, aad = new Uint8Array(0), tagLen = 4) {
  if (data.length < tagLen) return null;
  const rk = expandKey(key);
  const ct = data.subarray(0, data.length - tagLen);
  const encTag = data.subarray(data.length - tagLen);
  const pt = ctr(rk, nonce, ct);
  const s0 = aesEncryptBlock(rk, counterBlock(nonce, 0));
  const expected = cbcMac(rk, nonce, pt, aad, tagLen);
  let diff = 0;
  for (let i = 0; i < tagLen; i++) diff |= expected[i] ^ (encTag[i] ^ s0[i]);
  return diff === 0 ? pt : null;
}

// ---------- HMAC, HKDF, ECDH (WebCrypto) ----------

const subtle = globalThis.crypto.subtle;

export async function hmacSha256(key, data) {
  const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', k, data));
}

export async function hkdfSha256(ikm, salt, info, length) {
  const prk = await hmacSha256(salt && salt.length ? salt : new Uint8Array(32), ikm);
  const out = new Uint8Array(length);
  let prev = new Uint8Array(0);
  for (let pos = 0, counter = 1; pos < length; counter++) {
    prev = await hmacSha256(prk, concat(prev, info, new Uint8Array([counter])));
    const n = Math.min(prev.length, length - pos);
    out.set(prev.subarray(0, n), pos);
    pos += n;
  }
  return out;
}

async function generateKeyPair() {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const raw = new Uint8Array(await subtle.exportKey('raw', kp.publicKey)); // 04 || X || Y
  return { privateKey: kp.privateKey, publicRaw: raw.subarray(1) };
}

async function ecdh(own, remoteRaw) {
  if (remoteRaw.length !== 64) throw new MiAuthError('public key must be 64 bytes');
  const remote = await subtle.importKey('raw', concat(new Uint8Array([4]), remoteRaw), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: remote }, own.privateKey, 256));
}

// ---------- a queue with timeouts, for notifications ----------

export class Inbox {
  constructor() { this.items = []; this.waiters = []; this.closed = null; }
  push(v) {
    const w = this.waiters.shift();
    if (w) w.resolve(v); else this.items.push(v);
  }
  close(err) {
    this.closed = err || new Error('Closed');
    for (const w of this.waiters.splice(0)) w.reject(this.closed);
  }
  receive(timeoutMs, onTimeout) {
    if (this.items.length) return Promise.resolve(this.items.shift());
    if (this.closed) return Promise.reject(this.closed);
    return new Promise((resolve, reject) => {
      const w = { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } };
      const t = setTimeout(() => {
        const i = this.waiters.indexOf(w);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(onTimeout ? onTimeout() : new Error('Timed out'));
      }, timeoutMs);
      this.waiters.push(w);
    });
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      if (this.items.length) { yield this.items.shift(); continue; }
      if (this.closed) return;
      try { yield await new Promise((resolve, reject) => this.waiters.push({ resolve, reject })); } catch { return; }
    }
  }
}

// ---------- pairing and login ----------

export class MiAuthError extends Error {}
/** The measure no longer knows this pairing, usually because another app paired after it. */
export class PairingRejectedError extends MiAuthError {}

const b = unhex;
const CMD_GET_INFO = b('a2000000'), CMD_SET_KEY = b('15000000'), CMD_LOGIN = b('24000000'), CMD_AUTH = b('13000000');
const HDR_SEND_KEY_64 = b('000000030400'), HDR_SEND_DID = b('000000000200');
const HDR_SEND_RANDOM = b('0000000b0100'), HDR_SEND_INFO = b('0000000a0200');
const RCV_RDY = b('00000101'), RCV_OK = b('00000100');
const INLINE_RANDOM = b('0000020d'), INLINE_RANDOM_ACK = b('00000300');
const CFM_REGISTER_OK = b('11000000'), CFM_LOGIN_OK = b('21000000');
const FRAME_PAYLOAD = 18;

export const TOKEN_SIZE = 12;

/**
 * link: { writeUpnp(bytes), writeAvdtp(bytes), upnp: Inbox, avdtp: Inbox }
 */
export class MiAuth {
  constructor(link, { stepTimeoutMs = 8000, log = () => {}, randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n)) } = {}) {
    this.link = link; this.timeout = stepTimeoutMs; this.log = log; this.randomBytes = randomBytes;
  }

  /** Pairs and returns the 12-byte token. This replaces the measure's pairing with any other app. */
  async register() {
    const own = await generateKeyPair();
    this.log('Pairing: asking for device info');
    await this.link.writeUpnp(CMD_GET_INFO);
    const info = (await this.receiveParcel()).payload;
    const deviceId = info.length >= 24 ? info.subarray(4) : new Uint8Array(0);
    if (deviceId.length !== 20) throw new MiAuthError(`Unexpected device info (${info.length} bytes): ${hex(info)}`);
    this.log(`Pairing: device ID ${printable(deviceId)}`);

    this.log('Pairing: exchanging keys');
    await this.link.writeUpnp(CMD_SET_KEY);
    await this.sendParcel(HDR_SEND_KEY_64, own.publicRaw);
    const remoteKey = (await this.receiveParcel()).payload;
    if (remoteKey.length !== 64) throw new MiAuthError(`Unexpected public key length ${remoteKey.length}`);

    const derived = await hkdfSha256(await ecdh(own, remoteKey), null, utf8('mible-setup-info'), 64);
    const token = derived.slice(0, TOKEN_SIZE);
    const a = derived.slice(28, 44);
    const nonce = Uint8Array.from({ length: 12 }, (_, i) => 16 + i);
    await this.sendParcel(HDR_SEND_DID, ccmEncrypt(a, nonce, deviceId, utf8('devID')));

    this.log('Pairing: confirming');
    await this.link.writeUpnp(CMD_AUTH);
    const result = await this.receiveUpnp();
    if (!equal(result, CFM_REGISTER_OK)) throw new MiAuthError(`Pairing rejected (${hex(result)})`);
    this.log('Pairing: done');
    return token;
  }

  async login(token) {
    const appRandom = this.randomBytes(16);
    this.log('Login: sending random');
    await this.link.writeUpnp(CMD_LOGIN);
    await this.sendParcel(HDR_SEND_RANDOM, appRandom);

    const first = await this.receiveAvdtp();
    let deviceRandom;
    if (first.length === 20 && equal(first.subarray(0, 4), INLINE_RANDOM)) {
      await this.link.writeAvdtp(INLINE_RANDOM_ACK);
      deviceRandom = first.slice(4);
    } else {
      deviceRandom = (await this.receiveParcel(first)).payload;
    }
    if (deviceRandom.length !== 16) throw new MiAuthError(`Unexpected device random length ${deviceRandom.length}`);
    const deviceInfo = (await this.receiveParcel()).payload;

    const salt = concat(appRandom, deviceRandom);
    const saltInv = concat(deviceRandom, appRandom);
    const d = await hkdfSha256(token, salt, utf8('mible-login-info'), 64);
    const keys = new SessionKeys(d.slice(0, 16), d.slice(16, 32), d.slice(32, 36), d.slice(36, 40));
    if (!equal(await hmacSha256(keys.devKey, saltInv), deviceInfo)) {
      throw new PairingRejectedError("The measure doesn't recognise this pairing any more. Pair again or copy the pairing from Tapeline.");
    }
    this.log('Login: device proof checked');
    await this.sendParcel(HDR_SEND_INFO, await hmacSha256(keys.appKey, salt));
    const result = await this.receiveUpnp();
    if (!equal(result, CFM_LOGIN_OK)) throw new PairingRejectedError(`Login rejected (${hex(result)})`);
    this.log('Login: done');
    return keys;
  }

  async receiveParcel(first) {
    const header = first || await this.receiveAvdtp();
    if (header.length < 6 || header[0] !== 0 || header[1] !== 0) throw new MiAuthError(`Expected a data header, got ${hex(header)}`);
    const count = header[4] | (header[5] << 8);
    await this.link.writeAvdtp(RCV_RDY);
    const chunks = [];
    let index = 0;
    while (index < count) {
      const frame = await this.receiveAvdtp();
      if (frame.length < 2) throw new MiAuthError('Short frame');
      index = frame[0] | (frame[1] << 8);
      chunks.push(frame.subarray(2));
    }
    await this.link.writeAvdtp(RCV_OK);
    return { header, payload: concat(...chunks) };
  }

  async sendParcel(header, data) {
    await this.link.writeAvdtp(header);
    const ready = await this.receiveAvdtp();
    if (!equal(ready, RCV_RDY)) throw new MiAuthError(`Device not ready (${hex(ready)})`);
    for (let i = 0, n = 1; i < data.length; i += FRAME_PAYLOAD, n++) {
      await this.link.writeAvdtp(concat(new Uint8Array([n & 0xff, n >> 8]), data.subarray(i, i + FRAME_PAYLOAD)));
    }
    const ok = await this.receiveAvdtp();
    if (!equal(ok, RCV_OK)) throw new MiAuthError(`Data not accepted (${hex(ok)})`);
  }

  receiveAvdtp() { return this.link.avdtp.receive(this.timeout, () => new MiAuthError('The measure stopped responding')); }
  receiveUpnp() { return this.link.upnp.receive(this.timeout, () => new MiAuthError('The measure stopped responding')); }
}

// ---------- session frames ----------

const nonceFor = (iv, counter) =>
  concat(iv, new Uint8Array(4), new Uint8Array([counter & 0xff, (counter >> 8) & 0xff, (counter >> 16) & 0xff, (counter >>> 24) & 0xff]));

export class SessionKeys {
  constructor(devKey, appKey, devIv, appIv) { Object.assign(this, { devKey, appKey, devIv, appIv }); }
  /** One FEA8 notification: [counter u16 LE][AES-CCM ciphertext][4-byte tag]. */
  decryptRaw(frame) {
    if (frame.length < 7) return null;
    const counter = frame[0] | (frame[1] << 8);
    return ccmDecrypt(this.devKey, nonceFor(this.devIv, counter), frame.subarray(2));
  }
}

/** Seals app messages; one per connection, because the device ignores a counter it has seen. */
export class Sealer {
  constructor(keys) { this.keys = keys; this.counter = 0; }
  seal(plain) {
    this.counter++;
    const c = this.counter;
    return concat(new Uint8Array([c & 0xff, (c >> 8) & 0xff]), ccmEncrypt(this.keys.appKey, nonceFor(this.keys.appIv, c), plain));
  }
}

export const ATTR = { DISTANCE_TYPE: 0x04, DISTANCE_ID: 0x00, SETTING_TYPE: 0x02, REFERENCE_ID: 0x01, UNIT_ID: 0x02 };
const METHOD_REPORT = 0x80;
const FROM_APP = 0x10;

const valueWidth = (type) => ({ 0: 1, 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 9: 4, 7: 8, 8: 8, 10: 8 })[type];

/**
 * Parses a decrypted payload. Returns { kind: 'report', ack, attributes } | { kind: 'multi', ack } | { kind: 'other' }.
 * Every report must be acknowledged with `ack`, or the measure repeats it about every 50 s.
 */
export function parseFrame(p) {
  if (p.length < 4 || (p[0] & FROM_APP) || p[3] !== METHOD_REPORT) return { kind: 'other' };
  const ack = new Uint8Array([p[0] | FROM_APP, p[1]]);
  const headerKey = (p[0] << 8) | p[1];
  if (p[1] >> 4 !== 0) return { kind: 'multi', ack, headerKey };
  const attributes = [];
  let i = 4;
  while (i + 2 <= p.length) {
    const type = p[i];
    const width = valueWidth(type);
    if (width === undefined || i + 2 + width > p.length) break;
    let value = 0;
    for (let k = 0; k < width; k++) value = value * 256 + p[i + 2 + k];
    attributes.push({ type, id: p[i + 1], value });
    i += 2 + width;
  }
  return { kind: 'report', ack, headerKey, attributes };
}

export const valueOf = (report, type, id) => report.attributes.find((a) => a.type === type && a.id === id)?.value;

/** Message ids for app commands run 1..15. */
export const nextMsgId = (id) => (id % 15) + 1;

/** Sets a one-byte setting: [msgId][0][4][set][type 2][id][value]. */
export const setCommand = (msgId, id, value) => new Uint8Array([msgId, 0, 4, 0x01, ATTR.SETTING_TYPE, id, value]);

/** A free-form command for the log's experiments: [msgId][0][len][method][body...]. */
export const customCommand = (msgId, method, body) => concat(new Uint8Array([msgId, 0, body.length + 1, method]), body);

/** Readable summary of one decrypted payload, for the log. */
export function describePayload(plain) {
  const f = parseFrame(plain);
  if (f.kind === 'multi') return 'Multi-frame report (not decoded)';
  if (f.kind === 'other') return 'Other message';
  if (!f.attributes.length) return 'Report with no attributes';
  return 'Report: ' + f.attributes.map((a) => {
    if (a.type === ATTR.DISTANCE_TYPE && a.id === ATTR.DISTANCE_ID) return `distance ${a.value} mm`;
    if (a.type === ATTR.SETTING_TYPE && a.id === ATTR.REFERENCE_ID) return `edge ${['rear', 'front'][a.value] ?? a.value}`;
    if (a.type === ATTR.SETTING_TYPE && a.id === ATTR.UNIT_ID) return `unit ${['metres', 'feet'][a.value] ?? a.value}`;
    return `type ${a.type} id ${a.id} = ${a.value}`;
  }).join(', ');
}

// ---------- pairing codes shared with Tapeline ----------

export const PAIR_LINK_BASE = 'https://sparky-csc.github.io/tapeline/';

/**
 * A pairing goes between Tapeline and this page as a link whose secret sits after the #, which a
 * browser never sends to a server: .../tapeline/#pair=<24 hex>&name=<advertised>&label=<your name>
 * A bare 24-character token is accepted too.
 */
export function parsePairing(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const bare = t.replace(/\s/g, '');
  if (/^[0-9a-f]{24}$/i.test(bare)) return { token: bare.toLowerCase(), name: '', label: '' };
  const hash = t.includes('#') ? t.slice(t.indexOf('#') + 1) : t;
  const params = new URLSearchParams(hash);
  const token = (params.get('pair') || '').trim();
  if (!/^[0-9a-f]{24}$/i.test(token)) return null;
  return { token: token.toLowerCase(), name: (params.get('name') || '').slice(0, 60), label: (params.get('label') || '').slice(0, 60) };
}

export function pairingLink({ token, name = '', label = '' }) {
  const p = new URLSearchParams({ pair: token });
  if (name) p.set('name', name);
  if (label) p.set('label', label);
  return `${PAIR_LINK_BASE}#${p.toString()}`;
}

export const looksLikeLaserName = (name) => /^xiaojiang/i.test(name || '');
