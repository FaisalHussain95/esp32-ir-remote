// One toast at a time: a new one replaces the current one (never stacked).
// "Sent" toasts last 1.2 s; errors stay longer and may carry a Retry action.
const listeners = new Set();
let seq = 0;

export function toast(msg, kind = 'info', action) {
  const t = { id: ++seq, msg: String(msg && msg.message ? msg.message : msg), kind, action };
  listeners.forEach((l) => l(t));
}
export const toastErr = (e, action) => toast(e, 'err', action);
export const toastOk = (m) => toast(m, 'ok');
export const sent = (what) => toast(what ? `Sent · ${what}` : 'Sent', 'ok');

export function onToast(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}
