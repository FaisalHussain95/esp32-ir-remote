import { useEffect, useRef, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk, sent } from '../toast.js';
import { Icon } from './icons.jsx';
import { Hero, Banner } from './ui.jsx';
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
  const test = () => post('/api/codes/send', { from_capture: true }).then(() => sent('captured signal')).catch(toastErr);
  const save = async () => {
    try {
      await post('/api/codes', { name: name.trim(), device: device.trim(), from_capture: true });
      toastOk(`${name.trim()} saved to ${device.trim()}`);
      setName('');
      setFresh(false);
      reloadCodes();
    } catch (e) {
      toastErr(e);
    }
  };

  return (
    <main class="screen">
      <div class="page-h"><h1>Learn</h1></div>
      <div class="stack">
        <div class="card stack" style={{ alignItems: 'stretch' }}>
          <Hero icon="signal" card={false} small kind={state.learn ? 'ok' : ''} />
          <div class="center">
            <h2>{state.learn ? 'Listening…' : 'Copy a button from any remote'}</h2>
            <p class="muted" style={{ marginTop: '6px' }}>Point the original remote at the box’s receiver and press the button once.</p>
          </div>
          <button class={'btn btn-lg btn-block' + (state.learn ? '' : ' btn-primary')} aria-pressed={!!state.learn} onClick={toggle}>
            {state.learn ? 'Stop listening' : 'Start listening'}
          </button>
        </div>
        {cap && (
          <div class="card stack">
            <Banner kind={fresh ? 'info' : ''} icon={fresh ? 'check' : 'info'} title={fresh ? 'Signal captured' : 'Last captured signal'}>
              <span class="num">{cap.n} timings · #{cap.seq}</span>
            </Banner>
            <NameFields device={device} setDevice={setDevice} name={name} setName={setName} />
            <div class="two">
              <button class="btn" onClick={test}><Icon n="signal" s={20} />Test</button>
              <button class="btn btn-primary" disabled={!name.trim() || !device.trim()} onClick={save}>Save button</button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
