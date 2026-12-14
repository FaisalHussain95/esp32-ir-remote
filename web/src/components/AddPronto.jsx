import { useState } from 'preact/hooks';
import { Field } from './ui.jsx';
import { NameFields, TestSave } from './forms.jsx';
import { parsePronto } from '../codec.js';

export function AddPronto({ device: dev0, onSaved }) {
  const [device, setDevice] = useState(dev0 || '');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  let info = '';
  try {
    if (text.trim()) {
      const p = parsePronto(text);
      info = `${p.raw.length} durations · ${p.freq} Hz`;
    }
  } catch (e) {
    info = e.message;
  }
  const body = () => {
    const p = parsePronto(text);
    return { name: name.trim(), device: device.trim(), raw: p.raw, khz: p.khz };
  };
  return (
    <div>
      <NameFields device={device} setDevice={setDevice} name={name} setName={setName} />
      <Field label="Pronto hex" hint={info}>
        <textarea rows="5" value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="0000 006D 0022 0002 0157 00AC 0015 0016 …" spellcheck={false} />
      </Field>
      <TestSave body={body} onSaved={onSaved} canSave={name.trim() && device.trim() && text.trim()} after={() => { setName(''); setText(''); }} />
    </div>
  );
}
