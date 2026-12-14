import { useEffect, useRef, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { NameFields } from './forms.jsx';

// Only shown when the firmware reports an IR receiver (has_rx).
export function Learn({ state, refresh, reloadCodes }) {
  const [device, setDevice] = useState('');
  const [name, setName] = useState('');
  const seen = useRef(state.capture ? state.capture.seq : 0);
  const [fresh, setFresh] = useState(false);
  const cap = state.capture;

  useEffect(() => {
    if (cap && cap.seq !== seen.current) {
      seen.current = cap.seq;
      if (state.learn) setFresh(true);
    }
  }, [cap && cap.seq]);

  const toggle = async () => {
    try {
      await post('/api/learn', { enabled: !state.learn });
      setFresh(false);
      refresh().catch(() => {});
    } catch (e) {
      toastErr(e);
    }
  };
  const test = () => post('/api/codes/send', { from_capture: true }).then(() => toastOk('Sent')).catch(toastErr);
  const save = async () => {
    try {
      await post('/api/codes', { name: name.trim(), device: device.trim(), from_capture: true });
      toastOk(`Saved ${name}`);
      setName('');
      setFresh(false);
      reloadCodes();
    } catch (e) {
      toastErr(e);
    }
  };

  return (
    <section>
      <div class="card">
        <h3>Learn from a remote</h3>
        <p class="muted">Turn learning on, then point the original remote at the receiver and press a button.</p>
        <button class={'wide big' + (state.learn ? ' primary' : '')} onClick={toggle}>
          {state.learn ? '● Learning… (tap to stop)' : 'Start learning'}
        </button>
        {cap && (
          <p class={fresh ? 'ok' : 'muted'}>
            {fresh ? 'New signal captured' : 'Last capture'}: {cap.n} durations (#{cap.seq})
          </p>
        )}
        {cap && (
          <>
            <NameFields device={device} setDevice={setDevice} name={name} setName={setName} />
            <div class="actions">
              <span class="grow" />
              <button onClick={test}>▶ Test</button>
              <button class="primary" disabled={!name.trim() || !device.trim()} onClick={save}>Save button</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
