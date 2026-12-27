import { id, uuid } from './core.js';
const encoder = new TextEncoder();
export const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
export function decode(s) {
  const raw = atob(s), bytes = new Uint8Array(raw.length);
  for (let i=0; i<raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
export function encode(bytes) {
  const chunks = [];
  for (let i=0; i<bytes.length; i+=24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  return chunks.join('');
}
export async function channel(code, large = false) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(code)) throw Error('Скопируй все 22 символа кода с ПК.');
  const bytes = decode(code.replaceAll('-', '+').replaceAll('_', '/') + '==');
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const topic = 'ry8-' + (await digest(bytes)).slice(0, 32);
  return {
    topic,
    async seal(data) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const b = new Uint8Array(await crypto.subtle.encrypt({
        name: 'AES-GCM',
        iv
      }, key, encoder.encode(JSON.stringify(data))));
      if (!large && b.length > 2980) throw Error('Слишком много этапов');
      return 'r8.' + encode(iv) + encode(b);
    },
    async open(text) {
      if (typeof text !== 'string' || !text.startsWith('r8.') || text.length > (large ? 46000000 : 4096)) throw Error();
      const b = decode(text.slice(3));
      const plain = await crypto.subtle.decrypt({
        name: 'AES-GCM',
        iv: b.slice(0, 12)
      }, key, b.slice(12));
      return JSON.parse(new TextDecoder().decode(plain));
    }
  };
}
// MQTT 3.1.1 clean sessions, QoS 0, no retained messages.
const field = s => [s.length >> 8, s.length & 255, ...encoder.encode(s)];
const frame = (type, data) => {
  let size = data.length,
    header = [type];
  do {
    const digit = size % 128;
    size = Math.floor(size / 128);
    header.push(digit + (size ? 128 : 0));
  } while (size);
  return new Uint8Array([...header, ...data]);
};
export function transport(topic, opened, receive, down, alt = false) {
  const socket = new WebSocket(alt ? 'wss://public.cloud.shiftr.io/' : 'wss://broker.emqx.io:8084/mqtt', 'mqtt');
  socket.binaryType = 'arraybuffer';
  let pending = new Uint8Array(),
    closed = false,
    ready = false,
    last = Date.now();
  const send = (type, data) => socket.send(frame(type, data));
  function close() {
    closed = true;
    clearInterval(ping);
    socket.onclose = null;
    socket.close();
  }
  function fail() {
    if (!closed) {
      close();
      down();
    }
  }
  const ping = setInterval(() => {
    if (Date.now() - last > (ready ? 65000 : 20000)) return fail();
    if (ready && socket.readyState === 1) send(192, []);
  }, 20000);
  socket.onclose = fail;
  socket.onopen = () => send(16, [...field('MQTT'), 4, alt ? 194 : 2, 0, 60, ...field(id().replaceAll('-', '').slice(0, 22)), ...(alt ? [...field('public'), ...field('public')] : [])]);
  socket.onmessage = e => {
    if (closed) return;
    try {
      last = Date.now();
      if (e.data.byteLength > 65536) return fail();
      const joined = new Uint8Array(pending.length + e.data.byteLength);
      joined.set(pending);
      joined.set(new Uint8Array(e.data), pending.length);
      pending = joined;
      while (pending.length >= 2) {
        let i = 1,
          size = 0,
          factor = 1,
          d;
        do {
          if (i > 4) return fail();
          if (i >= pending.length) return;
          d = pending[i++];
          size += (d & 127) * factor;
          factor *= 128;
        } while (d & 128);
        if (size > 16384) return fail();
        if (i + size > pending.length) return;
        const type = pending[0],
          data = pending.slice(i, i + size);
        pending = pending.slice(i + size);
        if (type === 32) {
          if (data[1] !== 0) return fail();
          send(130, [0, 1, ...field(topic), 0]);
        } else if (type === 144) {
          if (data[2] !== 0) return fail();
          ready = true;
          opened();
        } else if (type === 48 && ready) {
          const n = 2 + data[0] * 256 + data[1],
            decode = new TextDecoder();
          if (decode.decode(data.slice(2, n)).replace(/^\//, '') === topic) receive(decode.decode(data.slice(n)));
        }
      }
    } catch {
      fail();
    }
  };
  return {
    close,
    publish: text => {
      if (!ready || socket.readyState !== 1) throw Error();
      send(48, [...field(topic), ...encoder.encode(text)]);
    }
  };
}

// Keep small packets unchanged. Every fragment goes through channel.seal.
// 1800 bytes become 2400 base64 characters, leaving room for the envelope.
const width = 1800,
  limit = 750;
export function* fragments(packet) {
  if (packet.kind !== 'put') {
    yield packet;
    return;
  }
  const bytes = encoder.encode(JSON.stringify(packet));
  if (bytes.length <= 2964) {
    yield packet;
    return;
  }
  const total = Math.ceil(bytes.length / width);
  if (total > limit) throw Error('Слишком много этапов');
  const transfer = id(),
    {
      session,
      rev
    } = packet;
  for (let seq = 0; seq < total; seq++) {
    const chunk = btoa(String.fromCharCode(...bytes.subarray(seq * width, (seq + 1) * width)));
    yield {
      kind: 'putPart',
      session,
      rev,
      transfer,
      seq,
      total,
      chunk
    };
  }
}
// One bounded transfer per receiver. Duplicates never extend the deadline.
export function collect(r, m) {
  if (!uuid(m.transfer) || m.transfer !== r.transfer || !Number.isInteger(m.total) || m.total < 1 || m.total > limit || !Number.isInteger(m.seq) || m.seq < 0 || m.seq >= m.total || typeof m.chunk !== 'string' || !m.chunk.length || m.chunk.length > 2400 || r.total && r.total !== m.total || r.parts[m.seq] !== undefined) return;
  r.total = m.total;
  r.parts[m.seq] = m.chunk;
  r.got++;
  if (r.got < r.total) return false;
  return JSON.parse(new TextDecoder('utf-8', {
    fatal: true
  }).decode(decode(r.parts.join(''))));
}
