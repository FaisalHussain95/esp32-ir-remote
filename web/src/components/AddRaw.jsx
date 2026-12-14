import { useState } from 'preact/hooks';
import { Field } from './ui.jsx';
import { NameFields, TestSave } from './forms.jsx';
import { parseRaw } from '../codec.js';

export function AddRaw({ device: dev0, onSaved }) {
  const [device, setDevice] = useState(dev0 || '');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [khz, setKhz] = useState(38);
  let info = 'Microseconds, mark first. Signs are ignored (ESPHome/Flipper style dumps work).';
  try {
    if (text.trim()) info = `${parseRaw(text).length} durations`;
  } catch (e) {
    info = e.message;
  }
  const body = () => ({ name: name.trim(), device: device.trim(), raw: parseRaw(text), khz: Number(khz) || 38 });
  return (
    <div>
      <NameFields device={device} setDevice={setDevice} name={name} setName={setName} />
      <Field label="Raw timings" hint={info}>
        <textarea rows="5" value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="9000, -4500, 560, -560, …" spellcheck={false} />
      </Field>
      <Field label="Carrier (kHz)"><input type="number" min="10" max="100" value={khz} onInput={(e) => setKhz(e.currentTarget.value)} /></Field>
      <TestSave body={body} onSaved={onSaved} canSave={name.trim() && device.trim() && text.trim()} after={() => { setName(''); setText(''); }} />
    </div>
  );
}
