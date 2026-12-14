const listeners = new Set();
let seq = 0;

export function toast(msg, kind = 'info') {
  const t = { id: ++seq, msg: String(msg && msg.message ? msg.message : msg), kind };
  listeners.forEach((l) => l(t));
}
export const toastErr = (e) => toast(e, 'err');
export const toastOk = (m) => toast(m, 'ok');

export function onToast(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}
