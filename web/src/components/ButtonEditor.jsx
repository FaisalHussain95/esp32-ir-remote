import { useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk, sent } from '../toast.js';
import { Icon } from './icons.jsx';
import { Sheet, Field, Input, Select } from './ui.jsx';

export function ButtonEditor({ code, devices, onClose, onSaved }) {
  const [name, setName] = useState(code.name);
  const [device, setDevice] = useState(code.device);
  const [repeat, setRepeat] = useState(String(code.repeat || 0));

  const save = async () => {
    try {
      await post('/api/codes/update', { id: code.id, name: name.trim(), device: device.trim(), repeat: Number(repeat) });
      toastOk('Saved');
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };
  const del = async () => {
    if (!confirm(`Delete button “${code.name}”?`)) return;
    try {
      await post('/api/codes/delete', { id: code.id });
      toastOk('Button deleted');
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };
  const test = () => post('/api/codes/send', { id: code.id }).then(() => sent(code.name)).catch(toastErr);

  return (
    <Sheet title="Edit button" onClose={onClose}>
      <p class="muted num" style={{ fontSize: '14px', marginTop: '-8px' }}>
        {code.kind === 'raw' ? `Raw · ${code.n} timings · ${code.khz} kHz` : `${code.protocol} · ${code.value} · ${code.bits} bits`}
      </p>
      <Field label="Name"><Input value={name} onInput={setName} maxLength={31} /></Field>
      <Field label="Device" hint="Type a new name to move the button to another device.">
        <Input value={device} onInput={setDevice} maxLength={23} list="devlist" />
      </Field>
      <datalist id="devlist">{devices.map((d) => <option key={d} value={d} />)}</datalist>
      <Field label={code.kind === 'raw' ? 'Extra sends' : 'Extra repeat frames'}>
        <Select value={repeat} onChange={setRepeat} options={[0, 1, 2, 3, 4, 5].map((n) => [String(n), n ? String(n) : 'None'])} />
      </Field>
      <div class="two">
        <button class="btn" onClick={test}><Icon n="signal" s={20} />Test</button>
        <button class="btn btn-primary" disabled={!name.trim() || !device.trim()} onClick={save}>Save</button>
      </div>
      <button class="link-btn danger" style={{ alignSelf: 'center' }} onClick={del}><Icon n="trash" s={18} />Delete button</button>
    </Sheet>
  );
}
