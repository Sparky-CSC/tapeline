/*
 * Web Bluetooth link to the measure, and the connection loop. Follows Tapeline's GattLink and
 * LaserDevice (connection loop after Zamer's RangefinderRepository, Apache License 2.0).
 */
import {
  Inbox, MiAuth, PairingRejectedError, Sealer, parseFrame, valueOf, ATTR, describePayload,
  setCommand, customCommand, nextMsgId, unhex, hex, spacedHex,
} from './proto.js';

const UUID = { XIAOMI: 0xfe95, VERSION: 0x0004, UPNP: 0x0010, AVDTP: 0x0019, DATA: 0xfeb7, DATA_WRITE: 0xfea7, DATA_NOTIFY: 0xfea8 };
const label = (u) => { const m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/i.exec(u); return m ? m[1].toUpperCase() : u; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A rolling packet log, like Tapeline's Bluetooth log screen. */
export class PacketLog {
  constructor(max = 600) { this.max = max; this.lines = []; this.listeners = new Set(); }
  add(kind, where, bytes, note = '') {
    const t = new Date();
    const line = { t, kind, where, hex: bytes ? spacedHex(bytes) : '', note };
    this.lines.push(line);
    if (this.lines.length > this.max) this.lines.splice(0, this.lines.length - this.max);
    this.listeners.forEach((f) => f(line));
  }
  info(msg) { this.add('INFO', '', null, msg); }
  error(msg) { this.add('ERROR', '', null, msg); }
  text() {
    return this.lines.map((l) => `${l.t.toISOString().slice(11, 23)} ${l.kind.padEnd(5)} ${l.where.padEnd(4)} ${l.hex}${l.note ? '  ' + l.note : ''}`).join('\n');
  }
}

class GattLink {
  constructor(device, log) {
    this.device = device; this.log = log;
    this.upnp = new Inbox(); this.avdtp = new Inbox(); this.frames = new Inbox();
    this.queue = Promise.resolve();
    this.onDisconnect = () => this.closeInboxes(new Error('Disconnected'));
  }

  async open(timeoutMs = 20000) {
    const d = this.device;
    this.upnp = new Inbox(); this.avdtp = new Inbox(); this.frames = new Inbox();
    d.removeEventListener('gattserverdisconnected', this.onDisconnect);
    d.addEventListener('gattserverdisconnected', this.onDisconnect);
    this.log.info(`Connecting to ${d.name || 'measure'}`);
    const server = await withTimeout(d.gatt.connect(), timeoutMs, 'Connection timed out');
    this.log.info('Connected');
    try {
      for (const s of await server.getPrimaryServices()) {
        const chars = await s.getCharacteristics().catch(() => []);
        this.log.info(`Service ${label(s.uuid)}: ${chars.map((c) => `${label(c.uuid)}(${props(c.properties)})`).join(', ')}`);
      }
    } catch { /* listing is only for the log */ }
    const xiaomi = await server.getPrimaryService(UUID.XIAOMI).catch(() => { throw new Error("This isn't a supported laser measure (no FE95 service)"); });
    this.upnpChar = await xiaomi.getCharacteristic(UUID.UPNP);
    this.avdtpChar = await xiaomi.getCharacteristic(UUID.AVDTP);
    this.versionChar = await xiaomi.getCharacteristic(UUID.VERSION).catch(() => null);
    const data = await server.getPrimaryService(UUID.DATA).catch(() => { throw new Error('Missing measurement service FEB7'); });
    this.writeChar = await data.getCharacteristic(UUID.DATA_WRITE);
    const notify = await data.getCharacteristic(UUID.DATA_NOTIFY);
    await this.listen(this.upnpChar, 'UPNP', this.upnp);
    await this.listen(this.avdtpChar, 'AVDTP', this.avdtp);
    await this.listen(notify, 'FEA8', this.frames);
  }

  async listen(ch, name, inbox) {
    ch.addEventListener('characteristicvaluechanged', (e) => {
      const v = new Uint8Array(e.target.value.buffer.slice(e.target.value.byteOffset, e.target.value.byteOffset + e.target.value.byteLength));
      this.log.add('RX', label(ch.uuid), v);
      inbox.push(v);
    });
    await ch.startNotifications();
    this.log.info(`Notifications on for ${label(ch.uuid)}`);
  }

  write(ch, data) {
    // Web Bluetooth refuses a second GATT operation while one is running, so writes go one at a time.
    const run = async () => {
      this.log.add('TX', label(ch.uuid), data);
      if (ch.writeValueWithoutResponse && ch.properties.writeWithoutResponse) await ch.writeValueWithoutResponse(data);
      else await ch.writeValue(data);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  writeUpnp(d) { return this.write(this.upnpChar, d); }
  writeAvdtp(d) { return this.write(this.avdtpChar, d); }
  writeData(d) { return this.write(this.writeChar, d); }

  async readVersion() {
    if (!this.versionChar) return null;
    try {
      const v = await this.versionChar.readValue();
      const bytes = new Uint8Array(v.buffer);
      this.log.add('RX', '0004', bytes, 'firmware');
      return String.fromCharCode(...bytes.filter((c) => c >= 0x20 && c <= 0x7e));
    } catch { return null; }
  }

  closeInboxes(err) { this.upnp.close(err); this.avdtp.close(err); this.frames.close(err); }

  close() {
    this.device.removeEventListener('gattserverdisconnected', this.onDisconnect);
    this.closeInboxes(new Error('Closed'));
    try { if (this.device.gatt.connected) this.device.gatt.disconnect(); } catch { /* already gone */ }
  }
}

const props = (p) => [p.read && 'R', p.write && 'W', p.writeWithoutResponse && 'Wnr', p.notify && 'N', p.indicate && 'I'].filter(Boolean).join('/');

function withTimeout(promise, ms, message) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(message)), ms); })]).finally(() => clearTimeout(t));
}

export const bluetoothAvailable = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;

/** Opens Chrome's chooser. With showAll, lists every nearby device in case the name filter misses it. */
export async function chooseMeasure(showAll = false) {
  const optionalServices = [UUID.XIAOMI, UUID.DATA];
  const opts = showAll
    ? { acceptAllDevices: true, optionalServices }
    : { filters: [{ namePrefix: 'XIAOJIANG' }, { namePrefix: 'xiaojiang' }, { namePrefix: 'Xiaojiang' }], optionalServices };
  return navigator.bluetooth.requestDevice(opts);
}

/** Measures this site was allowed to use before, where Chrome supports remembering them. */
export async function rememberedMeasures() {
  if (!navigator.bluetooth?.getDevices) return [];
  try { return await navigator.bluetooth.getDevices(); } catch { return []; }
}

/**
 * One measure at a time: login (or pairing), readings, settings and reconnecting while the page is open.
 * Events: state(state, detail), reading({mm, at, device}), settings({reference, unit}), info({name, firmware}).
 */
export class Laser extends EventTarget {
  constructor(pairings, log = new PacketLog()) {
    super();
    this.pairings = pairings; // { list(), save(p), forget(token), match(device) }
    this.log = log;
    this.state = 'idle';
    this.device = null;
    this.link = null;
    this.sealer = null;
    this.msgId = 15;
    this.settings = {};
    this.wantedUnit = null; // 0 metres, 1 feet; null leaves the measure's own screen alone
    this.lastReport = null;
    this.stopped = true;
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  setState(state, detail = '') { this.state = state; this.emit('state', { state, detail }); }

  /** Connects to a chosen device and keeps the connection up until disconnect(). */
  async connect(device, { quiet = false } = {}) {
    await this.disconnect();
    this.device = device;
    this.stopped = false;
    this.loop(quiet);
  }

  async disconnect() {
    this.stopped = true;
    this.link?.close();
    this.link = null;
    await sleep(50);
    if (this.state !== 'idle') this.setState('idle');
  }

  /** quiet: a try at page load; gives up after a few misses until someone connects for real. */
  async loop(quiet = false) {
    const device = this.device;
    let failures = 0, everConnected = false;
    while (!this.stopped && this.device === device) {
      const candidates = this.pairings.match(device);
      if (!candidates.length) { this.setState('needs-pairing'); this.stopped = true; return; }
      this.setState('connecting');
      const link = new GattLink(device, this.log);
      this.link = link;
      try {
        await link.open();
        let keys = null, used = null, rejected = 0;
        for (const p of candidates) {
          try {
            keys = await new MiAuth(link, { log: (m) => this.log.info(m) }).login(unhex(p.token));
            used = p;
            break;
          } catch (e) {
            if (!(e instanceof PairingRejectedError)) throw e;
            rejected++;
            this.log.error(`Login rejected: ${e.message}`);
            if (candidates.length > 1) { link.close(); await sleep(400); await link.open(); }
          }
        }
        if (!keys) {
          this.setState('rejected', candidates.length > 1 ? 'None of the saved pairings worked.' : '');
          this.stopped = true;
          link.close();
          return;
        }
        this.pairings.remember(used, device);
        this.sealer = new Sealer(keys);
        this.msgId = 15;
        const firmware = await link.readVersion();
        this.emit('info', { name: used.label || used.name || device.name || 'Measure', firmware, pairing: used });
        this.setState('connected');
        failures = 0;
        everConnected = true;
        for await (const frame of link.frames) {
          const plain = keys.decryptRaw(frame);
          if (!plain) { this.log.error('Could not decrypt a FEA8 frame'); continue; }
          this.log.add('PLAIN', 'FEA8', plain, describePayload(plain));
          const f = parseFrame(plain);
          if (f.kind !== 'other') await this.seal(f.ack).catch(() => {});
          if (f.kind === 'report') this.onReport(f, used);
        }
        throw new Error('Disconnected');
      } catch (e) {
        if (this.stopped || this.device !== device) break;
        this.log.error(`Connection dropped: ${e.message}`);
        failures++;
        if (quiet && !everConnected && failures >= 3) { this.stopped = true; this.setState('idle'); return; }
        this.setState('reconnecting', e.message);
      } finally {
        this.sealer = null;
        link.close();
      }
      // The measure turns itself off after a while; keep trying quietly while the page is open.
      await sleep(Math.min(1000 * failures, 8000));
    }
  }

  onReport(report, pairing) {
    const mm = valueOf(report, ATTR.DISTANCE_TYPE, ATTR.DISTANCE_ID);
    if (mm !== undefined) {
      const now = Date.now();
      const key = `${report.headerKey}:${mm}`;
      const repeat = this.lastReport && this.lastReport.key === key && now - this.lastReport.at < 60000;
      this.lastReport = { key, at: now };
      if (repeat) this.log.info('Ignored a repeated report');
      else this.emit('reading', { mm, at: now, device: pairing.label || pairing.name || '' });
    }
    const ref = valueOf(report, ATTR.SETTING_TYPE, ATTR.REFERENCE_ID);
    if (ref !== undefined) { this.settings.reference = ref; this.emit('settings', { ...this.settings }); }
    const unit = valueOf(report, ATTR.SETTING_TYPE, ATTR.UNIT_ID);
    if (unit !== undefined) {
      this.settings.unit = unit;
      this.emit('settings', { ...this.settings });
      if (this.wantedUnit != null && this.wantedUnit !== unit) this.setDeviceUnit(this.wantedUnit);
    }
  }

  async seal(plain) {
    if (!this.sealer || !this.link) throw new Error('Not connected');
    this.log.add('SENT', 'FEA7', plain);
    await this.link.writeData(this.sealer.seal(plain));
  }

  async command(build) {
    if (!this.sealer) return false;
    this.msgId = nextMsgId(this.msgId);
    try { await this.seal(build(this.msgId)); return true; } catch (e) { this.log.error(`Send failed: ${e.message}`); return false; }
  }

  /** 0 = rear edge, 1 = front edge. */
  setReference(edge) { return this.command((id) => setCommand(id, ATTR.REFERENCE_ID, edge)); }
  /** 0 = metres, 1 = feet on the measure's own screen. */
  setDeviceUnit(unit) { return this.command((id) => setCommand(id, ATTR.UNIT_ID, unit)); }
  sendCustom(method, body) { return this.command((id) => customCommand(id, method, body)); }

  /**
   * Pairs this page with the chosen measure. This replaces the measure's pairing with Tapeline or
   * Mi Home, so copying Tapeline's pairing is better when Tapeline is in use.
   */
  async pair(device) {
    await this.disconnect();
    this.setState('pairing');
    const link = new GattLink(device, this.log);
    try {
      await link.open();
      const token = await new MiAuth(link, { log: (m) => this.log.info(m) }).register();
      const p = this.pairings.save({ token: hex(token), name: device.name || '', label: '' });
      this.pairings.remember(p, device);
      this.log.info('Pairing saved');
    } catch (e) {
      this.log.error(`Pairing failed: ${e.message}`);
      this.setState('idle');
      throw e;
    } finally {
      link.close();
    }
    await sleep(600);
    return this.connect(device);
  }
}
