import { useState } from 'preact/hooks';
import { saveCode, testCode } from '../api.js';
import { toastErr, toastOk, sent } from '../toast.js';
import { Icon } from './icons.jsx';
import { SubPage, Field, Input, Hero } from './ui.jsx';
import { parseFlipper, flipperBody, flipperProblem, flipperSummary } from '../codec.js';

// Flipper Zero .ir import: parsed signals are converted on the device, raw signals stored as raw.
// Signals the firmware can't take are listed as skipped (checked here first, then by the device).
export function AddFlipper({ device: dev0, onBack, onClose, onSaved }) {
  const [file, setFile] = useState(null);
  const [sigs, setSigs] = useState([]);
  const [why, setWhy] = useState({}); // index → reason skipped
  const [done, setDone] = useState(null); // null | number imported
  const [device, setDevice] = useState(dev0 || '');
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);

  const load = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!f) return;
    try {
      const list = parseFlipper(await f.text());
      if (!list.length) throw new Error('No IR signals found in this file');
      const w = {};
      list.forEach((s, i) => {
        const p = flipperProblem(s);
        if (p) w[i] = p;
      });
      setFile(f);
      setSigs(list);
      setWhy(w);
      setDone(null);
      setAll(false);
      if (!dev0) setDevice(f.name.replace(/\.ir$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 23));
    } catch (err) {
      toastErr(err);
    }
  };

  const save = async () => {
    setBusy(true);
    const w = { ...why };
    let ok = 0;
    for (let i = 0; i < sigs.length; i++) {
      if (w[i]) continue;
      try {
        await saveCode(flipperBody(sigs[i], device.trim()));
        ok++;
      } catch (e) {
        w[i] = e.message;
        setWhy({ ...w });
      }
    }
    setBusy(false);
    setDone(ok);
    if (ok) {
      onSaved(null);
      toastOk(`${ok} buttons saved to ${device.trim()}`);
    }
  };

  const test = (s) => testCode(flipperBody(s, device.trim())).then(() => sent(s.name)).catch((e) => toastErr(`${s.name}: ${e.message}`));

  const skipped = sigs.map((s, i) => [s, i]).filter(([, i]) => why[i]);
  const good = sigs.map((s, i) => [s, i]).filter(([, i]) => !why[i]);
  const shown = all ? good : good.slice(0, 6);
  const picker = (label, cls) => (
    <label class={cls}>
      {label}
      <input type="file" accept=".ir,text/plain" class="sr" onChange={load} />
    </label>
  );

  return (
    <SubPage title={file ? 'Import result' : 'Import a file'} onBack={onBack}>
      {!file ? (
        <div class="flow">
          <Hero icon="file" />
          <div>
            <h1 style={{ marginBottom: '8px' }}>Import a Flipper Zero file</h1>
            <p class="muted">Choose a <b>.ir</b> file (for example from the Flipper IRDB). Every button in it becomes a button here.</p>
          </div>
          <span class="sp" />
          {picker(<><Icon n="upload" s={20} />Choose .ir file</>, 'btn btn-primary btn-lg btn-block')}
        </div>
      ) : (
        <>
          <div class="card tight" style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '16px' }}>
            <span class="tile-ic" style={{ margin: 0 }}><Icon n="file" /></span>
            <div class="rt"><b>{file.name}</b><small>Flipper Zero format · {sigs.length} buttons</small></div>
            {picker('Change', 'link-btn accent')}
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', marginBottom: '8px' }}>
            <span class="num" style={{ fontSize: '32px', fontWeight: 700 }}>{done !== null ? done : good.length}</span>
            <span class="muted">of {sigs.length} buttons {done !== null ? 'imported' : 'ready to import'}</span>
          </div>
          <div class="meter" role="img" aria-label={`${good.length} ok, ${skipped.length} skipped`} style={{ marginBottom: '16px' }}>
            <i style={{ width: `${(good.length / sigs.length) * 100}%`, background: 'var(--ok)' }} />
            {skipped.length > 0 && <i style={{ width: `${(skipped.length / sigs.length) * 100}%`, background: 'var(--danger)', marginLeft: '2px' }} />}
          </div>

          {skipped.length > 0 && (
            <>
              <div class="lbl"><span>Skipped · {skipped.length}</span></div>
              <div class="group" style={{ marginBottom: '16px' }}>
                {skipped.map(([s, i]) => (
                  <div key={i} class="row" style={{ minHeight: '52px' }}>
                    <span class="ri bad"><Icon n="x" s={16} w={2.2} /></span>
                    <span class="rt"><span class="sr">Skipped:</span><b class="num">{s.name}</b><small class="num">{why[i]}</small></span>
                  </div>
                ))}
              </div>
            </>
          )}

          <div class="lbl">
            <span>{done !== null ? 'Imported' : 'Ready'} · {good.length}</span>
            {good.length > 6 && <button class="link-btn" style={{ minHeight: 0 }} onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all'}</button>}
          </div>
          <div class="group" style={{ marginBottom: '16px' }}>
            {shown.map(([s, i]) => (
              <div key={i} class="row" style={{ minHeight: '52px' }}>
                <span class="ri ok"><Icon n="check" s={16} w={2.2} /></span>
                <span class="rt"><span class="sr">{done !== null ? 'Imported:' : 'Ready:'}</span><b class="num">{s.name}</b><small class="num">{flipperSummary(s)}</small></span>
                <button class="iconbtn" aria-label={`Test ${s.name}`} onClick={() => test(s)}><Icon n="signal" s={20} /></button>
              </div>
            ))}
          </div>

          {done === null ? (
            <>
              <Field label="Device name"><Input value={device} onInput={setDevice} maxLength={23} /></Field>
              <div style={{ height: '16px' }} />
              <button class="btn btn-primary btn-lg btn-block" disabled={busy || !device.trim() || !good.length} onClick={save}>
                {busy ? 'Saving…' : `Save ${good.length} buttons`}
              </button>
            </>
          ) : (
            <button class="btn btn-primary btn-lg btn-block" onClick={() => { onSaved(device.trim()); onClose(); }}>Open {device.trim()}</button>
          )}
        </>
      )}
    </SubPage>
  );
}
