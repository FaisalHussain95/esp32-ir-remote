import { useEffect, useMemo, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr } from '../toast.js';

// Sends "power on, cool, 24 °C" with each AC protocol in turn until the user says it worked.
// Protocols from the brand list come first (most likely), then the rest alphabetically.
export function FindMyAcWizard({ protocols, brands, onFound, onCancel }) {
  const list = useMemo(() => {
    const first = [];
    brands.forEach((b) => protocols.includes(b.protocol) && !first.includes(b.protocol) && first.push(b.protocol));
    return [...first, ...protocols.filter((p) => !first.includes(p))];
  }, [protocols, brands]);
  const [i, setI] = useState(-1);
  const [sending, setSending] = useState(false);
  const proto = list[i];
  const hint = brands.filter((b) => b.protocol === proto).map((b) => b.brand).join(', ');

  const send = async () => {
    if (!proto) return;
    setSending(true);
    try {
      await post('/api/ac/try', { protocol: proto, power: true, mode: 'cool', temp: 24 });
    } catch (e) {
      toastErr(`${proto}: ${e.message}`);
    }
    setSending(false);
  };
  useEffect(() => {
    if (i >= 0) send();
  }, [i]);

  if (!list.length) return <p class="muted">Protocol list not loaded yet.</p>;
  if (i < 0) {
    return (
      <div>
        <p>Turn your AC <b>off</b> with its own remote, point this device at it, then press Start.</p>
        <p class="muted">Each step sends <i>Power on · Cool · 24 °C</i> with one of {list.length} protocols. When the AC
          beeps or turns on, press <b>It worked</b>.</p>
        <div class="actions">
          <button onClick={onCancel}>Cancel</button>
          <span class="grow" />
          <button class="primary" onClick={() => setI(0)}>Start</button>
        </div>
      </div>
    );
  }
  return (
    <div class="wizard">
      <div class="progress"><div style={{ width: `${((i + 1) / list.length) * 100}%` }} /></div>
      <p class="muted center">Step {i + 1} of {list.length}</p>
      <h3 class="center">{proto}</h3>
      {hint && <p class="center muted">Used by: {hint}</p>}
      <p class="center">{sending ? 'Sending…' : 'Did the AC react?'}</p>
      <button class="wide primary big" disabled={sending} onClick={() => onFound(proto)}>✔ It worked</button>
      <div class="actions">
        <button disabled={i === 0 || sending} onClick={() => setI(i - 1)}>‹ Back</button>
        <button disabled={sending} onClick={send}>Send again</button>
        <button disabled={i >= list.length - 1 || sending} onClick={() => setI(i + 1)}>Next ›</button>
      </div>
      {i >= list.length - 1 && <p class="muted center">That was the last protocol. Turn the AC off and try Back, or check the LED wiring.</p>}
      <button class="wide ghost" onClick={onCancel}>Stop</button>
    </div>
  );
}
