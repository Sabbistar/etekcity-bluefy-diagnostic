'use strict';

const SCALE_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const MEASUREMENTS = '0000fff1-0000-1000-8000-00805f9b34fb';
const STALE_MS = 2000;
const MAX_LOG = 200;
const connectButton = document.querySelector('#connect');
const disconnectButton = document.querySelector('#disconnect');
const connection = document.querySelector('#connection');
const weight = document.querySelector('#weight');
const stability = document.querySelector('#stability');
const packets = document.querySelector('#packets');
const copyButton = document.querySelector('#copy');
const clearButton = document.querySelector('#clear');
const copyStatus = document.querySelector('#copy-status');
const log = [];
let active = null;
let lastDevice = null;
let busy = false;
let staleTimer;
let lastValid = null;
let lastReading = null;

function buttons() {
  connectButton.disabled = busy || Boolean(active) || !navigator.bluetooth || !isSecureContext;
  connectButton.textContent = lastDevice ? 'Reconnect' : 'Connect';
  disconnectButton.disabled = busy || !active;
}

function clearReading(message) {
  clearTimeout(staleTimer);
  lastValid = null;
  lastReading = null;
  weight.textContent = '—';
  stability.textContent = message;
}

function refreshReading() {
  if (lastValid === null) return;
  const remaining = STALE_MS - (performance.now() - lastValid);
  if (remaining <= 0) {
    clearReading('Reading expired. Waiting for a fresh packet.');
    return;
  }
  clearTimeout(staleTimer);
  staleTimer = setTimeout(refreshReading, remaining);
  weight.textContent = lastReading.grams.toFixed(1) + ' g';
  stability.textContent = lastReading.stability === 'unknown' ? 'Unknown stability flag.' :
    lastReading.stability === 'stable' ? 'Likely stable' : 'Likely unstable';
}

function renderLog() {
  packets.value = log.join('\n');
  packets.scrollTop = packets.scrollHeight;
  copyButton.disabled = clearButton.disabled = log.length === 0;
}

function notification(session, event) {
  if (active !== session || !session.device.gatt.connected) return;
  const view = event.target.value;
  if (!(view instanceof DataView)) {
    clearReading('Invalid notification. Waiting for a fresh packet.');
    return;
  }
  const data = ScalePacket.decode(view);
  const diagnostic = data ? '' : ' [ignored: unexpected length or header]';
  log.push(new Date().toISOString() + '  ' + ScalePacket.hex(view) + diagnostic);
  if (log.length > MAX_LOG) log.shift();
  if (!data) {
    clearReading('Unrecognized packet. Waiting for a fresh reading.');
  } else if (!document.hidden) {
    lastValid = performance.now();
    lastReading = data;
    refreshReading();
  }
  // Leave older packets selectable while the diagnostic log has focus.
  if (document.activeElement !== packets) renderLog();
}

function end(session, message) {
  if (active !== session) return;
  active = null;
  session.device.removeEventListener('gattserverdisconnected', session.lost);
  session.characteristic?.removeEventListener('characteristicvaluechanged', session.receive);
  if (session.device.gatt?.connected) session.device.gatt.disconnect();
  clearReading('Waiting for a reading.');
  connection.textContent = message;
  buttons();
}

async function connect() {
  if (busy || active) return;
  busy = true;
  connection.textContent = lastDevice ? 'Reconnecting…' : 'Choose your scale in the Bluetooth picker.';
  buttons();
  let session;
  try {
    // FFF0 may be absent from the advertisement. Ask only for that GATT service.
    const device = lastDevice || await navigator.bluetooth.requestDevice({
      acceptAllDevices: true, optionalServices: [SCALE_SERVICE]
    });
    session = {device};
    session.lost = () => end(session, 'Scale disconnected. Wake it and tap Reconnect.');
    session.receive = event => notification(session, event);
    active = session;
    device.addEventListener('gattserverdisconnected', session.lost);
    connection.textContent = 'Connecting to the scale…';
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SCALE_SERVICE);
    const characteristic = await service.getCharacteristic(MEASUREMENTS);
    if (active !== session) return;
    session.characteristic = characteristic;
    characteristic.addEventListener('characteristicvaluechanged', session.receive);
    await characteristic.startNotifications();
    if (active !== session) return;
    lastDevice = device;
    connection.textContent = 'Connected · listening for FFF1 notifications.';
  } catch (error) {
    if (session && active !== session) return;
    const wasReconnect = Boolean(lastDevice);
    lastDevice = null;
    const message = error.name === 'NotFoundError'
      ? 'Scale selection was cancelled, or the scale service was unavailable.'
      : 'Bluetooth connection failed (' + (error.name || 'Error') + ').';
    const detail = wasReconnect ? ' Wake the scale and tap Connect to select it again.' :
      ' Check Bluetooth permission, wake the scale, and select it again.';
    if (session) end(session, message + detail);
    else connection.textContent = message + detail;
  } finally {
    busy = false;
    buttons();
  }
}

connectButton.addEventListener('click', connect);
disconnectButton.addEventListener('click', () => {
  if (active) end(active, 'Disconnected. Tap Reconnect to use the same scale.');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearReading('Waiting for a fresh reading.');
  else refreshReading();
});
window.addEventListener('pagehide', () => {
  if (active) end(active, 'Disconnected. Tap Reconnect to resume.');
});
packets.addEventListener('blur', renderLog);
clearButton.addEventListener('click', () => {
  log.length = 0;
  renderLog();
  copyStatus.textContent = 'Log cleared.';
});
copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(log.join('\n'));
    copyStatus.textContent = 'Log copied.';
  } catch {
    renderLog();
    packets.focus();
    packets.select();
    copyStatus.textContent = 'Log selected. Use your device’s Copy command.';
  }
});

if (!isSecureContext) connection.textContent = 'Open the HTTPS test URL in Bluefy.';
else if (!navigator.bluetooth) connection.textContent = 'Web Bluetooth is unavailable here. Open the test URL in Bluefy and check permissions.';
buttons();
