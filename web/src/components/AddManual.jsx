import { useMemo, useState } from 'preact/hooks';
import { Field, Input, Select } from './ui.jsx';
import { NameFields, TestSave } from './forms.jsx';
import { fmtHex } from '../codec.js';

export function AddManual({ device: dev0, protocols, onSaved }) {
  const protos = useMemo(() => protocols.filter((p) => !p.ac && !p.state && p.name !== 'UNKNOWN').sort((a, b) => a.name.localeCompare(b.name)), [protocols]);
  const [device, setDevice] = useState(dev0 || '');
  const [name, setName] = useState('');
  const [proto, setProto] = useState('NEC');
  const [value, setValue] = useState('');
  const [bits, setBits] = useState('');
  const [repeat, setRepeat] = useState('0');
  const p = protos.find((x) => x.name === proto);

  const body = () => {
    const v = fmtHex(value);
    if (!/^0x[0-9A-F]{1,16}$/.test(v)) throw new Error('Value must be hex, e.g. 0x20DF10EF');
    const b = { name: name.trim(), device: device.trim(), protocol: proto, value: v, repeat: Number(repeat) || 0 };
    if (bits) b.bits = Number(bits);
    return b;
  };

  return (
    <>
      <NameFields device={device} setDevice={setDevice} name={name} setName={setName} />
      <Field label="Protocol">
        <Select value={proto} options={(protos.length ? protos : [{ name: 'NEC' }]).map((x) => [x.name, x.name])} onChange={(v) => { setProto(v); setBits(''); }} />
      </Field>
      <div class="two">
        <Field label="Value (hex)"><Input value={value} onInput={setValue} placeholder="0x20DF10EF" autocapitalize="characters" spellcheck={false} class="num" /></Field>
        <Field label="Bits"><Input type="number" min="1" max="64" inputmode="numeric" value={bits} placeholder={p ? String(p.bits) : ''} onInput={setBits} /></Field>
      </div>
      <Field label="Extra repeat frames">
        <Select value={repeat} onChange={setRepeat} options={[0, 1, 2, 3, 4, 5].map((n) => [String(n), n ? String(n) : 'None'])} />
      </Field>
      <TestSave body={body} onSaved={onSaved} canSave={name.trim() && device.trim() && value} after={() => { setName(''); setValue(''); }} />
    </>
  );
}
