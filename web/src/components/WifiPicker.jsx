import { useEffect, useState } from 'preact/hooks';
import { get } from '../api.js';
import { toastErr } from '../toast.js';
import { Icon } from './icons.jsx';
import { Field, Input, Bars } from './ui.jsx';

// Network list (scan) + password, shared by Settings and first-time setup.
export function WifiPicker({ ssid, setSsid, pass, setPass }) {
  const [nets, setNets] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState(false);
  const [show, setShow] = useState(false);

  const scan = async () => {
    setScanning(true);
    try {
      const n = await get('/api/wifi/scan');
      const seen = new Set();
      setNets((Array.isArray(n) ? n : []).filter((x) => x.ssid && !seen.has(x.ssid) && seen.add(x.ssid)));
    } catch (e) {
      toastErr(e);
    }
    setScanning(false);
  };
  useEffect(() => {
    scan();
  }, []);
  const sel = nets && nets.find((n) => n.ssid === ssid);

  return (
    <>
      <div>
        <div class="lbl">
          <span>Networks nearby</span>
          <button class="link-btn" style={{ minHeight: 0 }} disabled={scanning} onClick={scan}><Icon n="resend" s={16} />{scanning ? 'Scanning…' : 'Scan again'}</button>
        </div>
        <div class="group" role="listbox" aria-label="Wi-Fi networks">
          {!nets && <div class="row"><span class="spin" style={{ width: '24px', height: '24px' }} /><span class="rt"><small>Looking for networks…</small></span></div>}
          {nets && nets.length === 0 && <div class="row"><span class="rt"><small>No networks found. Move closer to the router and scan again.</small></span></div>}
          {nets && nets.map((n) => (
            <button key={n.ssid} role="option" aria-selected={n.ssid === ssid} class={'row' + (n.ssid === ssid ? ' sel' : '')} onClick={() => { setSsid(n.ssid); setManual(false); }}>
              <span class="rt"><b>{n.ssid}</b></span>
              {n.secure && <Icon n="lock" s={16} label="Secured" />}
              <Bars rssi={n.rssi} />
              {n.ssid === ssid && <Icon n="check" s={20} w={2.2} />}
            </button>
          ))}
        </div>
      </div>
      {manual && (
        <Field label="Network name (SSID)"><Input icon="wifi" value={ssid} onInput={setSsid} maxLength={32} autocapitalize="off" /></Field>
      )}
      {(!sel || sel.secure) && (
        <Field label={ssid ? `Password for ${ssid}` : 'Password'}>
          <Input icon="lock" type={show ? 'text' : 'password'} value={pass} onInput={setPass} maxLength={64} autocomplete="current-password"
            after={<button class="iconbtn" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={(e) => { e.preventDefault(); setShow(!show); }}><Icon n="eye" s={20} /></button>} />
        </Field>
      )}
      {!manual && (
        <button class="link-btn accent" style={{ alignSelf: 'flex-start' }} onClick={() => { setManual(true); setSsid(''); }}>Don’t see it? Enter network name</button>
      )}
    </>
  );
}
