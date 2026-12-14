// Device helpers shared by the remotes screens.
export function deviceIcon(name) {
  const n = name.toLowerCase();
  if (/\b(tv|television|monitor|screen)\b/.test(n)) return 'tv';
  if (/box|stb|set.?top|receiver|cable|sat|dish|android|fire/.test(n)) return 'box';
  if (/sound|speaker|audio|amp|music|hifi|bar\b/.test(n)) return 'speaker';
  if (/fan/.test(n)) return 'fan';
  if (/led|light|lamp|strip|bulb/.test(n)) return 'bulb';
  if (/\bac\b|air|cool/.test(n)) return 'ac';
  return 'remote';
}

export function groupDevices(codes) {
  const m = new Map();
  codes.forEach((c) => {
    if (!m.has(c.device)) m.set(c.device, []);
    m.get(c.device).push(c);
  });
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

