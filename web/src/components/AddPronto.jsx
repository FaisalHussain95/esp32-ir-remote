import { useState } from 'preact/hooks';
import { Field, Input, Seg } from './ui.jsx';
import { NameFields, TestSave } from './forms.jsx';
import { parsePronto, parseRaw } from '../codec.js';

// Pronto hex (converted to raw µs here) or raw timings pasted from a dump.
export function AddPronto({ device: dev0, onSaved }) {
  const [kind, setKind] = useState('pronto');
  const [device, setDevice] = useState(dev0 || '');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [khz, setKhz] = useState('38');
  const pronto = kind === 'pronto';

  let info = pronto ? 'Learned codes starting with 0000.' : 'Microseconds, mark first. Signs are ignored (ESPHome / Flipper dumps work).';
  let bad = false;
  try {
    if (text.trim()) {
      if (pronto) {
        const p = parsePronto(text);
        info = `${p.raw.length} timings · ${p.freq} Hz`;
      } else info = `${parseRaw(text).length} timings`;
    }
  } catch (e) {
    info = e.message;
    bad = true;
  }
  const body = () => {
    if (pronto) {
      const p = parsePronto(text);
      return { name: name.trim(), device: device.trim(), raw: p.raw, khz: p.khz };
    }
    return { name: name.trim(), device: device.trim(), raw: parseRaw(text), khz: Number(khz) || 38 };
  };
  return (
    <>
      <Seg label="Format" value={kind} options={[['pronto', 'Pronto hex'], ['raw', 'Raw timings']]} onChange={setKind} />
      <NameFields device={device} setDevice={setDevice} name={name} setName={setName} />
      <label class="field">
        <span class="fl">{pronto ? 'Pronto hex' : 'Raw timings'}</span>
        <Input area value={text} onInput={setText} spellcheck={false} rows="5"
          placeholder={pronto ? '0000 006D 0022 0002 0157 00AC 0015 0016 …' : '9000, -4500, 560, -560, …'} />
        <small class={bad ? 'bad-t' : ''} style={bad ? { color: 'var(--danger)' } : undefined}>{info}</small>
      </label>
      {!pronto && (
        <Field label="Carrier (kHz)"><Input type="number" min="10" max="100" inputmode="numeric" value={khz} onInput={setKhz} /></Field>
      )}
      <TestSave body={body} onSaved={onSaved} canSave={name.trim() && device.trim() && text.trim() && !bad} after={() => { setName(''); setText(''); }} />
    </>
  );
}
