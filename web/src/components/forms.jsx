import { useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { Field, Input } from './ui.jsx';
import { saveCode, testCode } from '../api.js';
import { toastErr, toastOk, sent } from '../toast.js';

// Device + button name inputs shared by the single-button forms.
export function NameFields({ device, setDevice, name, setName }) {
  return (
    <div class="two">
      <Field label="Device"><Input value={device} onInput={setDevice} maxLength={23} placeholder="Living room TV" /></Field>
      <Field label="Button"><Input value={name} onInput={setName} maxLength={31} placeholder="Power" /></Field>
    </div>
  );
}

// Test (send without saving) and Save for one code body; body() may throw a parse error.
export function TestSave({ body, onSaved, canSave, after }) {
  const [busy, setBusy] = useState(false);
  const run = async (save) => {
    let b;
    try {
      b = body();
    } catch (e) {
      return toastErr(e);
    }
    setBusy(true);
    try {
      if (save) {
        await saveCode(b);
        toastOk(`${b.name} saved to ${b.device}`);
        onSaved(b.device);
        after && after();
      } else {
        await testCode(b);
        sent(b.name || 'test');
      }
    } catch (e) {
      toastErr(e);
    }
    setBusy(false);
  };
  return (
    <div class="two">
      <button class="btn" disabled={busy} onClick={() => run(false)}><Icon n="signal" s={20} />Test</button>
      <button class="btn btn-primary" disabled={busy || !canSave} onClick={() => run(true)}>Save button</button>
    </div>
  );
}
