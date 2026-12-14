// Conversions done in the browser: Pronto hex, raw timing dumps, Flipper Zero .ir files.

// Pronto "learned" format: 0000 FREQ ONCE_PAIRS REPEAT_PAIRS, then durations in carrier periods.
// Carrier period = FREQ * 0.241246 us, i.e. frequency = 1e6 / (FREQ * 0.241246) Hz.
export function parsePronto(text) {
  const words = text.trim().split(/[\s,]+/).filter(Boolean).map((w) => {
    if (!/^[0-9a-fA-F]{1,4}$/.test(w)) throw new Error(`Not a Pronto word: ${w}`);
    return parseInt(w, 16);
  });
  if (words.length < 6) throw new Error('Pronto code too short');
  if (words[0] !== 0x0000) throw new Error('Only learned Pronto codes (starting with 0000) are supported');
  const freqWord = words[1];
  if (!freqWord) throw new Error('Invalid Pronto frequency word');
  const periodUs = freqWord * 0.241246;
  const freq = 1e6 / periodUs;
  const once = words[2] * 2;
  const rep = words[3] * 2;
  const body = words.slice(4);
  if (body.length < once + rep) throw new Error(`Pronto code truncated (need ${once + rep} words, got ${body.length})`);
  const seq = once > 0 ? body.slice(0, once) : body.slice(once, once + rep);
  if (seq.length < 4) throw new Error('Pronto code has too few durations');
  const raw = seq.map((w) => Math.max(1, Math.round(w * periodUs)));
  return { raw, khz: Math.round(freq / 1000), freq: Math.round(freq) };
}

// Accepts "9000, -4500, 560 ..." / "[9000,4500]" / "raw: 9000 4500" (signs ignored).
export function parseRaw(text) {
  const nums = (text.match(/-?\d+(\.\d+)?/g) || []).map((n) => Math.abs(Math.round(Number(n))));
  const raw = nums.filter((n) => n > 0);
  if (raw.length < 4) throw new Error('Paste at least 4 durations (microseconds)');
  if (raw.some((n) => n > 65535)) throw new Error('Durations must be below 65535 us');
  return raw;
}

// Little-endian hex bytes "07 00 00 00" → 7.
export function leHex(s) {
  const bytes = String(s || '').trim().split(/\s+/).filter(Boolean);
  let x = 0;
  bytes.slice(0, 4).forEach((b, i) => {
    x += parseInt(b, 16) * 2 ** (8 * i);
  });
  return x;
}

// Flipper Zero .ir file → [{name, type:'parsed'|'raw', protocol, address, command, frequency, data:[]}]
export function parseFlipper(text) {
  const out = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    const i = l.indexOf(':');
    if (i < 0) continue;
    const k = l.slice(0, i).trim().toLowerCase();
    const v = l.slice(i + 1).trim();
    if (k === 'name') {
      cur = { name: v };
      out.push(cur);
    } else if (cur) {
      if (k === 'type') cur.type = v.toLowerCase();
      else if (k === 'protocol') cur.protocol = v;
      else if (k === 'address') cur.address = leHex(v);
      else if (k === 'command') cur.command = leHex(v);
      else if (k === 'frequency') cur.frequency = Number(v);
      else if (k === 'data') cur.data = (cur.data || []).concat(v.split(/\s+/).filter(Boolean).map((n) => Math.abs(Number(n))));
    }
  }
  return out.filter((s) => s.type === 'parsed' || s.type === 'raw');
}

// Code body for POST /api/codes (or /api/codes/send) from a Flipper signal.
export function flipperBody(sig, device) {
  if (sig.type === 'raw') {
    return { name: sig.name, device, raw: sig.data || [], khz: Math.round((sig.frequency || 38000) / 1000) };
  }
  return { name: sig.name, device, flipper: { protocol: sig.protocol, address: sig.address, command: sig.command } };
}

export const fmtHex = (v) => {
  const s = String(v || '').trim();
  if (!s) return '';
  return '0x' + s.replace(/^0x/i, '').toUpperCase();
};

// Flipper "parsed" protocols the firmware converts (irlib_from_flipper).
export const FLIPPER_PROTOS = ['NEC', 'NECext', 'Samsung32', 'SIRC', 'SIRC15', 'SIRC20', 'RC5', 'RC5X', 'RC6'];
export const RAW_MAX = 1024;

// Why a Flipper signal can't be imported, or '' if it looks fine.
export function flipperProblem(sig) {
  if (sig.type === 'raw') {
    const n = (sig.data || []).length;
    if (n < 4) return 'Raw signal too short';
    if (n > RAW_MAX) return `Raw signal too long (${n.toLocaleString()} timings, max ${RAW_MAX.toLocaleString()})`;
    return '';
  }
  if (!FLIPPER_PROTOS.some((p) => p.toLowerCase() === String(sig.protocol || '').toLowerCase())) return `Unknown protocol: ${sig.protocol || '?'}`;
  if (sig.address === undefined || sig.command === undefined) return 'Missing address or command';
  return '';
}

const hx = (n) => '0x' + Number(n || 0).toString(16).toUpperCase().padStart(2, '0');
export const flipperSummary = (sig) =>
  sig.type === 'raw' ? `Raw · ${(sig.data || []).length} timings · ${Math.round((sig.frequency || 38000) / 1000)} kHz` : `${sig.protocol} · ${hx(sig.address)} ${hx(sig.command)}`;
