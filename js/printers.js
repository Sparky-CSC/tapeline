// Sending bytes straight to a receipt or label printer, from Chrome or Edge.
//   Bluetooth: Bluetooth LE printers, through Web Bluetooth (Android, Windows, Mac, Chromebook).
//   USB:       printers plugged in by cable, through WebUSB (Android, Chromebook, Mac, Linux; on Windows
//              only when the printer has no Windows driver holding it).
//   Serial:    "Bluetooth serial" (classic Bluetooth) printers paired in the computer's Bluetooth settings,
//              and USB-serial printers, through Web Serial (desktop Chrome and Edge).
// Anything else, including AirPrint and printers with a driver, goes through the print dialog instead.

const KEY = 'tapeline.printers';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const write = (v) => localStorage.setItem(KEY, JSON.stringify(v));

/** Saved printers: { id, name, kind: receipt|label, lang: escpos|tspl|zpl, via: bluetooth|usb|serial, width, labelSize, labelW, labelH, dpi, cut, deviceId, usb: {vendorId, productId, serialNumber}, serial: {usbVendorId, usbProductId, bluetoothServiceClassId} } */
export const printers = {
  list: read,
  get: (id) => read().find((p) => p.id === id),
  save(p) {
    const list = read();
    const i = list.findIndex((x) => x.id === p.id);
    if (i >= 0) list[i] = { ...list[i], ...p }; else list.push({ ...p, id: p.id || crypto.randomUUID() });
    write(list);
    return list.find((x) => x.id === (p.id || list.at(-1).id));
  },
  forget(id) { write(read().filter((p) => p.id !== id)); },
};

export const LANGS = [
  { id: 'escpos', kind: 'receipt', label: 'Receipt printer (ESC/POS)' },
  { id: 'tspl', kind: 'label', label: 'Label printer, TSPL (Munbyn, Rollo, TSC…)' },
  { id: 'zpl', kind: 'label', label: 'Label printer, ZPL (Zebra)' },
];

export const VIAS = [
  { id: 'bluetooth', label: 'Bluetooth', available: () => !!navigator.bluetooth },
  { id: 'usb', label: 'USB cable', available: () => !!navigator.usb },
  { id: 'serial', label: 'Serial port (computers)', available: () => !!navigator.serial },
];

// Services that Bluetooth LE receipt and label printers commonly put their "send data" characteristic in.
const BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];
const SPP = '00001101-0000-1000-8000-00805f9b34fb';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Opens the browser's chooser for the connection and returns what to remember about the printer. */
export async function choosePrinter(via) {
  if (via === 'bluetooth') {
    const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
    held.set(device.id, device);
    return { deviceId: device.id, name: device.name || 'Bluetooth printer' };
  }
  if (via === 'usb') {
    const device = await navigator.usb.requestDevice({ filters: [] });
    return { usb: { vendorId: device.vendorId, productId: device.productId, serialNumber: device.serialNumber || '' }, name: device.productName || 'USB printer' };
  }
  const port = await navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [SPP] });
  const info = port.getInfo();
  return { serial: info, name: info.bluetoothServiceClassId ? 'Bluetooth serial printer' : 'Serial printer' };
}

// Bluetooth devices picked in this visit. Chrome forgets them on reload unless it can remember devices.
const held = new Map();

async function bluetoothDevice(p) {
  if (held.has(p.deviceId)) return held.get(p.deviceId);
  if (navigator.bluetooth.getDevices) {
    const d = (await navigator.bluetooth.getDevices()).find((x) => x.id === p.deviceId);
    if (d) { held.set(d.id, d); return d; }
  }
  // Chrome can't reopen it on its own, so ask again; the chooser needs this click.
  const d = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  held.set(d.id, d);
  if (d.id !== p.deviceId) printers.save({ id: p.id, deviceId: d.id, name: p.name });
  return d;
}

/** The first characteristic in the printer's services that takes writes. */
async function writableCharacteristic(server) {
  const services = await server.getPrimaryServices();
  const ordered = services.sort((a, b) => (BLE_SERVICES.indexOf(a.uuid) + 1 || 99) - (BLE_SERVICES.indexOf(b.uuid) + 1 || 99));
  for (const s of ordered) {
    let chars = [];
    try { chars = await s.getCharacteristics(); } catch { continue; }
    const c = chars.find((x) => x.properties.writeWithoutResponse) || chars.find((x) => x.properties.write);
    if (c) return c;
  }
  throw new Error("This Bluetooth device has nowhere to send print data. It may not be a printer, or it may need its own app");
}

async function sendBluetooth(p, bytes) {
  const device = await bluetoothDevice(p);
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const c = await writableCharacteristic(server);
  const noReply = c.properties.writeWithoutResponse;
  const chunk = noReply ? 100 : 180;
  for (let i = 0; i < bytes.length; i += chunk) {
    const part = bytes.slice(i, i + chunk);
    if (noReply) { await c.writeValueWithoutResponse(part); await sleep(20); } else await c.writeValueWithResponse(part);
  }
  // Leave the link up for a moment so the printer gets the tail end, then let it go.
  setTimeout(() => { try { device.gatt.disconnect(); } catch { /* gone */ } }, 4000);
}

async function sendUsb(p, bytes) {
  const all = await navigator.usb.getDevices();
  let device = all.find((d) => d.vendorId === p.usb?.vendorId && d.productId === p.usb?.productId && (d.serialNumber || '') === (p.usb?.serialNumber || ''));
  if (!device) device = await navigator.usb.requestDevice({ filters: p.usb ? [{ vendorId: p.usb.vendorId, productId: p.usb.productId }] : [] });
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const ifaces = device.configuration.interfaces;
    const pick = ifaces.find((i) => i.alternates[0].interfaceClass === 7) || ifaces[0];
    const out = pick.alternates[0].endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
    if (!out) throw new Error("Couldn't find the printer's data connection on this USB device");
    await device.claimInterface(pick.interfaceNumber);
    for (let i = 0; i < bytes.length; i += 4096) await device.transferOut(out.endpointNumber, bytes.slice(i, i + 4096));
    await device.releaseInterface(pick.interfaceNumber);
  } catch (e) {
    if (/claim|Unable to claim|Access denied/i.test(e.message)) throw new Error('This computer already has a driver for that printer. Use "Print dialog" instead');
    throw e;
  } finally {
    await device.close().catch(() => {});
  }
}

async function sendSerial(p, bytes) {
  const ports = await navigator.serial.getPorts();
  const same = (a = {}, b = {}) => ['usbVendorId', 'usbProductId', 'bluetoothServiceClassId'].every((k) => a[k] === b[k]);
  let port = ports.find((x) => same(x.getInfo(), p.serial));
  if (!port) port = await navigator.serial.requestPort({ allowedBluetoothServiceClassIds: [SPP] });
  await port.open({ baudRate: Number(p.baud) || 9600 });
  try {
    const w = port.writable.getWriter();
    await w.write(bytes);
    await w.close();
  } finally {
    await port.close().catch(() => {});
  }
}

/** Sends the bytes to a saved printer. Throws an Error with a message to show. */
export async function sendToPrinter(p, bytes) {
  if (p.via === 'bluetooth') return sendBluetooth(p, bytes);
  if (p.via === 'usb') return sendUsb(p, bytes);
  if (p.via === 'serial') return sendSerial(p, bytes);
  throw new Error('Unknown printer connection');
}
