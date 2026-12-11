// Ported from Tapeline's MiProtocolTest (vectors from Zamer, Apache License 2.0). Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv } from 'node:crypto';
import {
  hex, unhex, concat, ccmEncrypt, ccmDecrypt, aesEncryptBlock, SessionKeys, Sealer, parseFrame, valueOf, ATTR,
  setCommand, nextMsgId, MiAuth, Inbox, hkdfSha256, parsePairing, pairingLink, PairingRejectedError,
} from '../js/proto.js';

test('AES block matches node crypto', () => {
  for (let n = 0; n < 20; n++) {
    const key = crypto.getRandomValues(new Uint8Array(16));
    const block = crypto.getRandomValues(new Uint8Array(16));
    const c = createCipheriv('aes-128-ecb', key, null); c.setAutoPadding(false);
    const want = concat(c.update(block), c.final());
    // expandKey isn't exported; go through CCM's building block via a one-block CTR check instead
    const nonce = new Uint8Array(12);
    const ks = ccmEncrypt(key, nonce, new Uint8Array(16), new Uint8Array(0), 4).subarray(0, 16);
    const c2 = createCipheriv('aes-128-ctr', key, Uint8Array.from([2, ...nonce, 0, 0, 1])); // counter block 1
    assert.equal(hex(ks), hex(c2.update(new Uint8Array(16))));
    assert.ok(want.length === 16);
  }
});

const ccmVectors = [
  ['0104070a0d101316191c1f2225282b2e', '020d18232e39444f5a65707b', '', '', '137734f5'],
  ['1215181b1e2124272a2d303336393c3f', '07121d28333e49545f6a7580', '', '0a1724313e4b58', 'b38ee3f85165fd170b9394'],
  ['2326292c2f3235383b3e4144474a4d50', '0c17222d38434e59646f7a85', '092643607d', '111e2b3845525f6c798693a0adbac7d4e1eefb0815222f3c', '5e60705aa6859f4777f8ea4dc91bb29fdeb5922db668e2a3afa7e3f7'],
  ['34373a3d404346494c4f5255585b5e61', '111c27323d48535e69747f8a', '', '1825323f4c596673808d9aa7b4c1cedbe8f5020f', '02202da58d75c4ad29f634aab1e8276d9a7b94ab1a20db19'],
  ['45484b4e5154575a5d606366696c6f72', '16212c37424d58636e79848f', '092643607d9ab7', '1f2c394653606d7a8794a1aebbc8d5e2effc091623303d4a5764717e8b98a5b2bf', '5c9939a5fb3de42077ccd380563b1d3c32fecdc54292c89d6aadad0772c32e2d602b1d092a'],
];

test('CCM matches pyca cryptography vectors', () => {
  for (const [k, n, a, p, c] of ccmVectors) {
    assert.equal(hex(ccmEncrypt(unhex(k), unhex(n), unhex(p), unhex(a))), c);
    assert.equal(hex(ccmDecrypt(unhex(k), unhex(n), unhex(c), unhex(a))), p);
  }
});

test('CCM rejects tampered data', () => {
  const [k, n, a, , c] = ccmVectors[2];
  const bad = unhex(c); bad[3] ^= 1;
  assert.equal(ccmDecrypt(unhex(k), unhex(n), bad, unhex(a)), null);
});

const session = new SessionKeys(unhex('930ea6c77879cd9f1b28c3b62cf3ca65'), unhex('857e1e6258148b6a3b87710182e03a99'), unhex('df3b10e5'), unhex('2f9c872a'));

test('decrypts real measurements', () => {
  const m1 = parseFrame(session.decryptRaw(unhex('0300e1a01fdf6c1986fd7023fb31')));
  const m2 = parseFrame(session.decryptRaw(unhex('040058d3299a37dda3eaa90a8b07')));
  assert.deepEqual(m1.attributes, [{ type: 4, id: 0, value: 1463 }]);
  assert.deepEqual(m2.attributes, [{ type: 4, id: 0, value: 434 }]);
});

test('decrypts settings reports', () => {
  const reference = parseFrame(session.decryptRaw(unhex('01006d0926c408cb2248da3cd2')));
  const unit = parseFrame(session.decryptRaw(unhex('0200426e003d795463e97bcc39')));
  assert.equal(valueOf(reference, ATTR.SETTING_TYPE, ATTR.REFERENCE_ID), 0);
  assert.equal(valueOf(unit, ATTR.SETTING_TYPE, ATTR.UNIT_ID), 0);
  assert.equal(hex(reference.ack), '1000');
});

test('parses reports and skips other methods', () => {
  const r = parseFrame(unhex('0300068002020104000a5b'));
  assert.deepEqual(r.attributes, [{ type: 2, id: 2, value: 1 }, { type: 4, id: 0, value: 2651 }]);
  assert.equal(hex(r.ack), '1300');
  assert.equal(parseFrame(unhex('030001ff00')).kind, 'other');
  const m = parseFrame(unhex('02100580040005b7'));
  assert.equal(m.kind, 'multi');
  assert.equal(hex(m.ack), '1210');
});

test('message ids cycle 1..15 and commands seal under a growing counter', () => {
  assert.equal(nextMsgId(15), 1);
  assert.equal(nextMsgId(14), 15);
  const command = setCommand(3, ATTR.UNIT_ID, 1);
  assert.equal(hex(command), '03000401020201');
  const s = new Sealer(session);
  assert.deepEqual([1, 2, 3, 4, 5].map(() => hex(s.seal(command).subarray(0, 2))), ['0100', '0200', '0300', '0400', '0500']);
  const s2 = new Sealer(session); for (let i = 0; i < 4; i++) s2.seal(new Uint8Array(0));
  const frame = s2.seal(command);
  assert.equal(frame.length, 13);
  const nonce = concat(session.appIv, new Uint8Array(4), new Uint8Array([5, 0, 0, 0]));
  assert.equal(hex(ccmDecrypt(session.appKey, nonce, frame.subarray(2))), hex(command));
});

test('rejects frames from another session', () => {
  const other = new SessionKeys(session.appKey, session.devKey, session.appIv, session.devIv);
  assert.equal(other.decryptRaw(unhex('0300e1a01fdf6c1986fd7023fb31')), null);
});

function scriptedLink(script, upnpAfterLast) {
  const link = { upnp: new Inbox(), avdtp: new Inbox(), upnpWrites: [], index: 0 };
  link.writeUpnp = async (d) => { link.upnpWrites.push(hex(d)); };
  link.writeAvdtp = async (d) => {
    const step = script[link.index];
    assert.ok(step, `unexpected write ${hex(d)}`);
    assert.equal(hex(d), step[0], `AVDTP write #${link.index}`);
    link.index++;
    for (const r of step.slice(1)) link.avdtp.push(unhex(r));
    if (link.index === script.length) link.upnp.push(unhex(upnpAfterLast));
  };
  return link;
}

test('login matches a recorded session', async () => {
  const link = scriptedLink([
    ['0000000b0100', '00000101'],
    ['010070fdf4d78fed636cafa838ea1c3feda8', '00000100', '0000000d0100'],
    ['00000101', '010092acfd7519f2f070c32ac276bc5a7872'],
    ['00000100', '0000000c0200'],
    ['00000101', '0100a8c49cb833cea6cdc9df40f9390d3f578aa3', '0200f0cb3504cf325df53cfc371eb237'],
    ['00000100'],
    ['0000000a0200', '00000101'],
    ['01003041cd0247af8aa5fe82dd17bcaf43a690bb'],
    ['02009ed1e390b5252b5e7c4c89a553b9', '00000100'],
  ], '21000000');
  const keys = await new MiAuth(link, { randomBytes: () => unhex('70fdf4d78fed636cafa838ea1c3feda8') }).login(unhex('caba10d7494e3f63482c5266'));
  assert.equal(hex(keys.devKey), hex(session.devKey));
  assert.equal(hex(keys.appIv), hex(session.appIv));
  assert.equal(link.index, 9);
  assert.deepEqual(link.upnpWrites, ['24000000']);
});

test('login with the wrong token is reported as a lost pairing', async () => {
  const link = scriptedLink([
    ['0000000b0100', '00000101'],
    ['010070fdf4d78fed636cafa838ea1c3feda8', '00000100', '0000000d0100'],
    ['00000101', '010092acfd7519f2f070c32ac276bc5a7872'],
    ['00000100', '0000000c0200'],
    ['00000101', '0100a8c49cb833cea6cdc9df40f9390d3f578aa3', '0200f0cb3504cf325df53cfc371eb237'],
    ['00000100'],
  ], '21000000');
  await assert.rejects(
    new MiAuth(link, { randomBytes: () => unhex('70fdf4d78fed636cafa838ea1c3feda8') }).login(unhex('000000000000000000000000')),
    PairingRejectedError,
  );
});

test('register round trip against a simulated device', async () => {
  const subtle = crypto.subtle;
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const devPub = new Uint8Array(await subtle.exportKey('raw', kp.publicKey)).subarray(1);
  const info = unhex('0100000000626c742e302e7a616d65723074657374303030');
  const link = { upnp: new Inbox(), avdtp: new Inbox() };
  let outbound = [], after = () => {}, inboundLeft = 0, inbound = [], kind = '', appKey, idCt, derivedToken, receivedId;
  const sendParcel = (header, payload, then = () => {}) => {
    outbound = [];
    for (let i = 0, n = 1; i < payload.length; i += 18, n++) outbound.push(concat(new Uint8Array([n, 0]), payload.subarray(i, i + 18)));
    after = then;
    link.avdtp.push(unhex(header));
  };
  link.writeUpnp = async (d) => {
    const h = hex(d);
    if (h === 'a2000000') sendParcel('000000000200', info);
    else if (h === '15000000') kind = 'key';
    else if (h === '13000000') {
      const remote = await subtle.importKey('raw', concat(new Uint8Array([4]), appKey), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: remote }, kp.privateKey, 256));
      const dd = await hkdfSha256(shared, null, new TextEncoder().encode('mible-setup-info'), 64);
      derivedToken = dd.slice(0, 12);
      receivedId = ccmDecrypt(dd.slice(28, 44), Uint8Array.from({ length: 12 }, (_, i) => 16 + i), idCt, new TextEncoder().encode('devID'));
      link.upnp.push(unhex(receivedId ? '11000000' : '12000000'));
    }
  };
  link.writeAvdtp = async (d) => {
    const h = hex(d);
    if (h === '00000101') { outbound.forEach((f) => link.avdtp.push(f)); outbound = []; }
    else if (h === '00000100') { const a = after; after = () => {}; a(); }
    else if (inboundLeft === 0 && d.length === 6 && d[0] === 0) {
      if (h === '000000000200') kind = 'did';
      inboundLeft = d[4]; inbound = []; link.avdtp.push(unhex('00000101'));
    } else if (inboundLeft > 0) {
      inbound.push(d.subarray(2));
      if (--inboundLeft === 0) {
        link.avdtp.push(unhex('00000100'));
        const got = concat(...inbound);
        if (kind === 'key') { appKey = got; sendParcel('000000030400', devPub); } else idCt = got;
      }
    }
  };
  const token = await new MiAuth(link).register();
  assert.equal(hex(token), hex(derivedToken));
  assert.equal(hex(receivedId), '00626c742e302e7a616d65723074657374303030');
});

test('pairing links round trip and keep the secret after the #', () => {
  const link = pairingLink({ token: 'caba10d7494e3f63482c5266', name: 'XIAOJIANG.CC_1C32', label: 'Shop measure' });
  assert.ok(link.startsWith('https://sparky-csc.github.io/tapeline/#pair='));
  assert.deepEqual(parsePairing(link), { token: 'caba10d7494e3f63482c5266', name: 'XIAOJIANG.CC_1C32', label: 'Shop measure' });
  assert.deepEqual(parsePairing('CABA10D7494E3F63482C5266'), { token: 'caba10d7494e3f63482c5266', name: '', label: '' });
  assert.equal(parsePairing('nope'), null);
  assert.equal(parsePairing('#pair=1234'), null);
});
