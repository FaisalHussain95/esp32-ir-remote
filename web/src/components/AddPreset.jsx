import { useMemo, useState } from 'preact/hooks';
import { saveCode, testCode } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Field, Select, Text } from './ui.jsx';

const uniq = (a) => [...new Set(a)].sort();

export function AddPreset({ device, presets, onSaved, onClose }) {
  const all = presets.devices || [];
  const [cat, setCat] = useState('');
  const [brand, setBrand] = useState('');
  const [pick, setPick] = useState(-1);
  const [devName, setDevName] = useState(device || '');
  const [progress, setProgress] = useState(null);

  const list = useMemo(() => all.map((p, i) => ({ ...p, i })).filter((p) => (!cat || p.category === cat) && (!brand || p.brand === brand)), [all, cat, brand]);
  const sel = pick >= 0 ? all[pick] : null;
  const body = (b) => ({ name: b.name, device: devName.trim(), protocol: sel.protocol, value: b.value, bits: sel.bits, repeat: sel.repeat || 0 });
  const powerBtn = sel && (sel.buttons.find((b) => /^power$/i.test(b.name)) || sel.buttons.find((b) => /power|on/i.test(b.name)) || sel.buttons[0]);

  const choose = (i) => {
    setPick(i);
    const p = all[i];
    if (!device) setDevName(`${p.brand} ${p.category}`.slice(0, 23));
  };

  const test = () => testCode(body(powerBtn)).then(() => toastOk(`Sent ${powerBtn.name}: did the device react?`)).catch(toastErr);

  const addAll = async () => {
    let ok = 0, fail = 0;
    setProgress(0);
    for (const b of sel.buttons) {
      try {
        await saveCode(body(b));
        ok++;
      } catch (e) {
        fail++;
        if (fail === 1) toastErr(`${b.name}: ${e.message}`);
      }
      setProgress(ok + fail);
    }
    onSaved();
    if (fail) toastErr(`${ok} buttons added, ${fail} failed`);
    else {
      toastOk(`${ok} buttons added to ${devName}`);
      onClose();
    }
    setProgress(null);
  };

  if (!all.length) return <p class="muted">No presets available.</p>;

  if (sel) {
    return (
      <div>
        <p><b>{sel.brand}</b> · {sel.model}<br /><small class="muted">{sel.protocol} · {sel.buttons.length} buttons · confidence: {sel.confidence || '?'}</small></p>
        <Field label="Device name"><Text value={devName} onInput={setDevName} maxLength={23} /></Field>
        <p class="muted small">Point at the device and test the {powerBtn ? powerBtn.name : 'Power'} button first. If nothing happens, go back and try another preset for the same brand.</p>
        {powerBtn && <button class="wide big" onClick={test}>▶ Test “{powerBtn.name}”</button>}
        {progress !== null && <div class="progress"><div style={{ width: `${(progress / sel.buttons.length) * 100}%` }} /></div>}
        <div class="actions">
          <button onClick={() => setPick(-1)}>‹ Back</button>
          <span class="grow" />
          <button class="primary" disabled={progress !== null || !devName.trim()} onClick={addAll}>
            Add {sel.buttons.length} buttons
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div class="row2">
        <Field label="Category">
          <Select value={cat} options={[['', 'All'], ...uniq(all.map((p) => p.category)).map((c) => [c, c])]} onChange={(v) => { setCat(v); setBrand(''); }} />
        </Field>
        <Field label="Brand">
          <Select value={brand} options={[['', 'All'], ...uniq(all.filter((p) => !cat || p.category === cat).map((p) => p.brand)).map((b) => [b, b])]} onChange={setBrand} />
        </Field>
      </div>
      <div class="list">
        {list.map((p) => (
          <button key={p.i} class="list-item" onClick={() => choose(p.i)}>
            <b>{p.brand}</b> <span class="muted">{p.category}</span>
            <small>{p.model} · {p.buttons.length} buttons{p.confidence ? ` · ${p.confidence}` : ''}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
