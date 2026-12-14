import { useState } from 'preact/hooks';
import { Field, Text } from './ui.jsx';
import { saveCode, testCode } from '../api.js';
import { toastErr, toastOk } from '../toast.js';

// Device + button name inputs shared by the single-button forms.
export function NameFields({ device, setDevice, name, setName }) {
  return (
    <div class="row2">
      <Field label="Device"><Text value={device} onInput={setDevice} maxLength={23} placeholder="Living room TV" /></Field>
      <Field label="Button"><Text value={name} onInput={setName} maxLength={31} placeholder="Power" /></Field>
    </div>
  );
}

// Test (send without saving) and Save for one code body; body() may throw a parse error.
export function TestSave({ body, onSaved, canSave, after }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn, msg) => {
    let b;
    try {
      b = body();
    } catch (e) {
      return toastErr(e);
    }
    setBusy(true);
    try {
      await fn(b);
      toastOk(msg);
      if (fn === saveCode) {
        onSaved();
        after && after();
      }
    } catch (e) {
      toastErr(e);
    }
    setBusy(false);
  };
  return (
    <div class="actions">
      <span class="grow" />
      <button disabled={busy} onClick={() => run(testCode, 'Sent')}>▶ Test</button>
      <button class="primary" disabled={busy || !canSave} onClick={() => run(saveCode, 'Button saved')}>Save button</button>
    </div>
  );
}
