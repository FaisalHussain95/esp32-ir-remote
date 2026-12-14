import { useEffect, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Icon } from './icons.jsx';
import { Hero, Tips, Steps, Banner } from './ui.jsx';
import { WifiPicker } from './WifiPicker.jsx';

// First-time setup on the box's own access point (device.ap and no station IP yet).
export function Setup({ state, refresh, onSkip }) {
  const dev = state.device;
  const [step, setStep] = useState(1);
  const [ssid, setSsid] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [since, setSince] = useState(0);
  const [now, setNow] = useState(Date.now());
  const host = `${dev.name || 'ir-remote'}.local`;

  // Step 3: keep polling (the app-level poll also runs) and tick for the timeout message.
  useEffect(() => {
    if (step !== 3) return;
    const t = setInterval(() => {
      setNow(Date.now());
      refresh().catch(() => {});
    }, 2000);
    return () => clearInterval(t);
  }, [step]);

  const connect = async () => {
    setBusy(true);
    try {
      await post('/api/wifi', { ssid, password: pass });
      setSince(Date.now());
      setNow(Date.now());
      setStep(3);
    } catch (e) {
      toastErr(e);
    }
    setBusy(false);
  };

  const joined = !!dev.ip && dev.ssid === ssid;
  const slow = step === 3 && !joined && now - since > 45000;
  const copy = () => {
    const done = () => toastOk('Copied');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(host).then(done, () => {});
    else {
      const t = document.createElement('textarea');
      t.value = host;
      document.body.appendChild(t);
      t.select();
      try {
        document.execCommand('copy');
        done();
      } catch {}
      t.remove();
    }
  };

  return (
    <div class="col">
      <header class="topbar">
        <span class="ri" style={{ width: '28px', height: '28px', color: 'var(--cool)' }}><Icon n="signal" s={18} /></span>
        <span class="name">{dev.ap_ssid || dev.name}</span>
        <span class="faint num" style={{ marginLeft: 'auto', fontSize: '14px' }}>Step {step} of 3</span>
      </header>
      <div class="setup-bar" role="img" aria-label={`Setup progress, step ${step} of 3`}>
        {[1, 2, 3].map((i) => <i key={i} class={i <= step ? 'on' : ''} />)}
      </div>
      <main class="screen">
        {step === 1 && (
          <div class="flow" style={{ gap: '24px', paddingTop: '12px' }}>
            <Hero icon="wifi" />
            <div>
              <h1 style={{ fontSize: '30px', lineHeight: 1.15, marginBottom: '10px' }}>Welcome! Let’s get your remote online.</h1>
              <p class="muted">It takes about a minute. Once it’s on your home Wi-Fi, every phone in the house can use it.</p>
            </div>
            <Tips items={[
              ['wifi', 'Choose your home Wi-Fi'],
              ['lock', 'Type its password'],
              ['globe', <>Open <b>{host}</b> on your phone</>],
            ]} />
            <span class="sp" />
            <button class="btn btn-primary btn-lg btn-block" onClick={() => setStep(2)}>Get started</button>
            <button class="link-btn" style={{ alignSelf: 'center' }} onClick={onSkip}>Use without Wi-Fi for now</button>
          </div>
        )}
        {step === 2 && (
          <div class="flow" style={{ gap: '16px' }}>
            <div>
              <h1 style={{ fontSize: '26px', marginBottom: '6px' }}>Choose your home Wi-Fi</h1>
              <p class="muted">The box works with 2.4 GHz networks.</p>
            </div>
            <WifiPicker ssid={ssid} setSsid={setSsid} pass={pass} setPass={setPass} />
            <span class="sp" />
            <button class="btn btn-primary btn-lg btn-block" disabled={!ssid || busy} onClick={connect}>{busy ? 'Connecting…' : 'Connect'}</button>
          </div>
        )}
        {step === 3 && (
          <div class="flow">
            <div class="card stack">
              <h1 style={{ fontSize: '24px' }}>{joined ? `Connected to ${ssid}` : `Connecting to ${ssid}…`}</h1>
              <Steps items={[
                [joined ? `Joined ${ssid}` : `Joining ${ssid}`, joined ? 'done' : slow ? 'todo' : 'now'],
                [dev.ip ? `Got address ${dev.ip}` : 'Getting an address', dev.ip ? 'done' : 'todo'],
                [dev.time ? 'Clock synced' : 'Syncing the clock', dev.time ? 'done' : joined ? 'now' : 'todo'],
              ]} />
            </div>
            {slow && (
              <Banner kind="err" title="Can’t join that network yet">
                Check the password and that it’s a 2.4 GHz network. Your phone may also have left the box’s Wi-Fi “{dev.ap_ssid}”: rejoin it to see progress.
              </Banner>
            )}
            {slow && <button class="btn btn-block" onClick={() => setStep(2)}>Back to Wi-Fi list</button>}
            {joined && (
              <>
                <div>
                  <h2 style={{ marginBottom: '12px' }}>Two last steps</h2>
                  <ol class="tips">
                    <li><span class="ri num" style={{ color: 'var(--text)', fontWeight: 700 }}>1</span><span>Switch your phone back to <b>{ssid}</b> Wi-Fi.</span></li>
                    <li><span class="ri num" style={{ color: 'var(--text)', fontWeight: 700 }}>2</span><span>Open this address in your browser:</span></li>
                  </ol>
                </div>
                <div class="card tight url-card">
                  <span>{host}</span>
                  <button class="btn btn-sm" onClick={copy}><Icon n="copy" s={18} />Copy</button>
                </div>
                <p class="muted" style={{ fontSize: '14px' }}>
                  If that doesn’t open (some Android phones), use <b class="num" style={{ color: 'var(--text)' }}>{dev.ip}</b> instead.
                </p>
                <span class="sp" />
                <a class="btn btn-primary btn-lg btn-block" href={`http://${host}/`}>Open my remote</a>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
