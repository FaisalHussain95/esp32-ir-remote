import { useState } from 'preact/hooks';
import { saveCode, testCode } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Field, Text } from './ui.jsx';
import { parseFlipper, flipperBody } from '../codec.js';

// Flipper Zero .ir import: parsed signals are converted on the device, raw signals stored as raw.
export function AddFlipper({ device: dev0, onSaved }) {
  const [device, setDevice] = useState(dev0 || '');
  const [sigs, setSigs] = useState([]);
  const [status, setStatus] = useState({});
  const [busy, setBusy] = useState(false);

  const load = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    if (!f) return;
    try {
      const list = parseFlipper(await f.text());
      if (!list.length) throw new Error('No signals found in this file');
      setSigs(list);
      setStatus({});
      if (!dev0) setDevice(f.name.replace(/\.ir$/i, '').replace(/[_-]+/g, ' ').slice(0, 23));
    } catch (err) {
      toastErr(err);
    }
  };

  const importAll = async () => {
    setBusy(true);
    let ok = 0;
    const st = {};
    for (let i = 0; i < sigs.length; i++) {
      try {
        await saveCode(flipperBody(sigs[i], device.trim()));
        st[i] = '✔';
        ok++;
      } catch (e) {
        st[i] = '✘ ' + e.message;
      }
      setStatus({ ...st });
    }
    setBusy(false);
    onSaved();
    (ok === sigs.length ? toastOk : toastErr)(`${ok} of ${sigs.length} buttons imported`);
  };

  const test = (s) => testCode(flipperBody(s, device.trim())).then(() => toastOk(`Sent ${s.name}`)).catch((e) => toastErr(`${s.name}: ${e.message}`));

  return (
    <div>
      <Field label="Flipper Zero .ir file">
        <input type="file" accept=".ir,text/plain" onChange={load} />
      </Field>
      {sigs.length > 0 && (
        <>
          <Field label="Device name"><Text value={device} onInput={setDevice} maxLength={23} /></Field>
          <div class="list">
            {sigs.map((s, i) => (
              <div key={i} class="list-item row">
                <div class="grow">
                  <b>{s.name}</b>
                  <small>{s.type === 'raw' ? `raw · ${(s.data || []).length} · ${s.frequency || 38000} Hz` : `${s.protocol} · addr ${s.address} · cmd ${s.command}`}</small>
                  {status[i] && <small class={status[i][0] === '✔' ? 'ok' : 'bad'}>{status[i]}</small>}
                </div>
                <button class="small" onClick={() => test(s)}>▶</button>
              </div>
            ))}
          </div>
          <div class="actions">
            <span class="grow" />
            <button class="primary" disabled={busy || !device.trim()} onClick={importAll}>Import {sigs.length} buttons</button>
          </div>
        </>
      )}
    </div>
  );
}
