import { useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Modal, Field, Text } from './ui.jsx';

export function ButtonEditor({ code, devices, onClose, onSaved }) {
  const [name, setName] = useState(code.name);
  const [device, setDevice] = useState(code.device);
  const [repeat, setRepeat] = useState(code.repeat || 0);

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
    if (!confirm(`Delete button "${code.name}"?`)) return;
    try {
      await post('/api/codes/delete', { id: code.id });
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };
  const test = () => post('/api/codes/send', { id: code.id }).then(() => toastOk('Sent')).catch(toastErr);

  return (
    <Modal title="Edit button" onClose={onClose}>
      <p class="muted small">
        {code.kind === 'raw' ? `Raw · ${code.n} durations · ${code.khz} kHz` : `${code.protocol} · ${code.value} · ${code.bits} bits`}
      </p>
      <Field label="Name"><Text value={name} onInput={setName} maxLength={31} /></Field>
      <Field label="Device">
        <Text value={device} onInput={setDevice} maxLength={23} list="devlist" />
        <datalist id="devlist">{devices.map((d) => <option key={d} value={d} />)}</datalist>
      </Field>
      <Field label={code.kind === 'raw' ? 'Extra sends (0–5)' : 'Extra repeat frames (0–5)'}>
        <input type="number" min="0" max="5" value={repeat} onInput={(e) => setRepeat(e.currentTarget.value)} />
      </Field>
      <div class="actions">
        <button class="danger" onClick={del}>Delete</button>
        <span class="grow" />
        <button onClick={test}>Test</button>
        <button class="primary" disabled={!name.trim() || !device.trim()} onClick={save}>Save</button>
      </div>
    </Modal>
  );
}
