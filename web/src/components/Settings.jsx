import { useState } from 'preact/hooks';
import { post, saveCode } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Icon } from './icons.jsx';
import { Row, Sheet, Dialog, Field, Input, Select, Switch, Bars, Progress, fmtBytes, fmtDuration } from './ui.jsx';
import { WifiPicker } from './WifiPicker.jsx';
import { Firmware, Restarting } from './Firmware.jsx';

const TZS = [
  ['UTC0', 'UTC'],
  ['PKT-5', 'Pakistan (PKT)'],
  ['IST-5:30', 'India (IST)'],
  ['<+06>-6', 'Bangladesh (UTC+6)'],
  ['<+04>-4', 'UAE / Oman (UTC+4)'],
  ['<+03>-3', 'Saudi Arabia / Turkey (UTC+3)'],
  ['EET-2EEST,M3.5.0/3,M10.5.0/4', 'Eastern Europe (EET)'],
  ['CET-1CEST,M3.5.0,M10.5.0/3', 'Central Europe, Paris (CET)'],
  ['GMT0BST,M3.5.0/1,M10.5.0', 'UK / Ireland (GMT)'],
  ['EST5EDT,M3.2.0,M11.1.0', 'US Eastern'],
  ['CST6CDT,M3.2.0,M11.1.0', 'US Central'],
  ['MST7MDT,M3.2.0,M11.1.0', 'US Mountain'],
  ['PST8PDT,M3.2.0,M11.1.0', 'US Pacific'],
  ['CST-8', 'China (CST)'],
  ['JST-9', 'Japan (JST)'],
  ['AEST-10AEDT,M10.1.0,M4.1.0/3', 'Australia East (Sydney)'],
];
const tzName = (tz) => (TZS.find(([v]) => v === tz) || [0, tz || 'Not set'])[1];

function WifiSheet({ dev, onClose }) {
  const [ssid, setSsid] = useState('');
  const [pass, setPass] = useState('');
  const [forget, setForget] = useState(false);
  const connect = async () => {
    try {
      await post('/api/wifi', { ssid, password: pass });
      toastOk(`Connecting to ${ssid}… if this page stops, open http://${dev.name}.local`);
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };
  const doForget = () =>
    post('/api/wifi/forget')
      .then(() => { toastOk('Wi-Fi forgotten: the box starts its setup network'); onClose(); })
      .catch(toastErr);
  return (
    <>
      <Sheet title="Wi-Fi" onClose={onClose}>
        <WifiPicker ssid={ssid} setSsid={setSsid} pass={pass} setPass={setPass} />
        <button class="btn btn-primary btn-lg btn-block" disabled={!ssid} onClick={connect}>Connect</button>
        {dev.ssid && <button class="link-btn danger" style={{ alignSelf: 'center' }} onClick={() => setForget(true)}><Icon n="trash" s={18} />Forget {dev.ssid}</button>}
      </Sheet>
      {forget && (
        <Dialog label="Forget Wi-Fi" onClose={() => setForget(false)}>
          <h2>Forget {dev.ssid}?</h2>
          <p class="muted" style={{ marginBottom: '16px' }}>The box leaves your network and opens its setup Wi-Fi “{dev.ap_ssid || dev.name}”.</p>
          <div class="two">
            <button class="btn" onClick={() => setForget(false)}>Cancel</button>
            <button class="btn btn-danger solid" onClick={doForget}>Forget</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

// One-setting sheets: friendly name, host name, time zone.
function EditSheet({ what, dev, onClose, refresh }) {
  const [v, setV] = useState(what === 'tz' ? (TZS.some(([x]) => x === dev.tz) ? dev.tz : 'custom') : dev[what]);
  const [custom, setCustom] = useState(dev.tz || '');
  const save = async () => {
    const val = what === 'tz' && v === 'custom' ? custom.trim() : String(v).trim();
    if (what === 'name' && !/^[a-z0-9-]{1,31}$/i.test(val)) return toastErr('Hostname: letters, digits and dashes only');
    if (!val) return;
    try {
      await post('/api/settings', { [what]: val });
      toastOk('Saved');
      refresh().catch(() => {});
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };
  const title = { friendly: 'Friendly name', name: 'Hostname', tz: 'Time zone' }[what];
  return (
    <Sheet title={title} onClose={onClose}>
      {what === 'friendly' && <Field label="Shown at the top of every page"><Input value={v} onInput={setV} maxLength={47} /></Field>}
      {what === 'name' && <Field label="Name on the network" hint={`Open the remote at http://${v || 'ir-remote'}.local`}><Input value={v} onInput={setV} maxLength={31} autocapitalize="off" /></Field>}
      {what === 'tz' && (
        <>
          <Field label="Used by schedules"><Select value={v} onChange={setV} options={[...TZS, ['custom', 'Custom POSIX TZ…']]} /></Field>
          {v === 'custom' && <Field label="POSIX TZ string" hint="e.g. CET-1CEST,M3.5.0,M10.5.0/3"><Input value={custom} onInput={setCustom} maxLength={63} autocapitalize="off" /></Field>}
        </>
      )}
      <button class="btn btn-primary btn-lg btn-block" onClick={save}>Save</button>
    </Sheet>
  );
}

function PasswordSheet({ dev, onClose }) {
  const [user, setUser] = useState(dev.auth_user || 'admin');
  const [pass, setPass] = useState('');
  const save = async () => {
    try {
      await post('/api/settings', { auth_user: user, auth_pass: pass });
      toastOk('Password set: the browser will ask for it');
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      toastErr(e);
    }
  };
  return (
    <Sheet title="Web password" onClose={onClose}>
      <p class="muted" style={{ fontSize: '14px' }}>Phones that open the remote must type this once. Write it down: a factory reset is the only way to clear a lost password.</p>
      <Field label="User"><Input value={user} onInput={setUser} maxLength={31} autocomplete="username" autocapitalize="off" /></Field>
      <Field label="Password"><Input type="password" value={pass} onInput={setPass} maxLength={63} autocomplete="new-password" /></Field>
      <button class="btn btn-primary btn-lg btn-block" disabled={!user || !pass} onClick={save}>Save password</button>
    </Sheet>
  );
}

export function Settings({ state, refresh, codes, reloadCodes }) {
  const dev = state.device;
  const [sheet, setSheet] = useState(null); // wifi | friendly | name | tz | pass
  const [dialog, setDialog] = useState(null); // nopass | restart | reset
  const [keep, setKeep] = useState(true);
  const [fw, setFw] = useState(false);
  const [restarting, setRestarting] = useState(null);
  const [prog, setProg] = useState(null);
  const connected = !!dev.ip;

  const disablePass = async () => {
    try {
      await post('/api/settings', { auth_pass: '' });
      toastOk('Password removed');
      setDialog(null);
      refresh().catch(() => {});
    } catch (e) {
      toastErr(e);
    }
  };

  const restore = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!f) return;
    let list;
    try {
      list = JSON.parse(await f.text());
      if (!Array.isArray(list)) list = list.codes;
      if (!Array.isArray(list)) throw new Error('Not a code backup file');
    } catch (err) {
      return toastErr(err);
    }
    let ok = 0, fail = 0;
    setProg(0);
    for (const c of list) {
      const b = { name: c.name, device: c.device, repeat: c.repeat || 0 };
      if (Array.isArray(c.raw)) Object.assign(b, { raw: c.raw, khz: c.khz || 38 });
      else if (c.kind !== 'raw' && c.protocol) Object.assign(b, { protocol: c.protocol, value: c.value, bits: c.bits });
      try {
        await saveCode(b);
        ok++;
      } catch {
        fail++;
      }
      setProg(((ok + fail) / list.length) * 100);
    }
    setProg(null);
    reloadCodes();
    refresh().catch(() => {});
    (fail ? toastErr : toastOk)(`Restored ${ok} codes${fail ? `, ${fail} failed` : ''}`);
  };

  const restart = () => post('/api/restart').then(() => { setDialog(null); setRestarting('restart'); }).catch(toastErr);
  const reset = () =>
    post('/api/factory_reset', { confirm: true, keep_codes: keep })
      .then(() => { setDialog(null); setRestarting('reset'); })
      .catch(toastErr);

  const storePct = dev.fs_total ? (dev.fs_used / dev.fs_total) * 100 : 0;

  return (
    <main class="screen">
      <div class="page-h"><h1>Settings</h1></div>

      <div class="group-t first">Wi-Fi</div>
      <div class="group">
        <button class="row" onClick={() => setSheet('wifi')}>
          <span class="ri"><Icon n="wifi" s={18} /></span>
          <span class="rt">
            <b>{dev.ssid || 'Not connected'}</b>
            <small>{connected ? `Connected · ${dev.rssi} dBm · ${dev.ip}` : dev.ap ? `Setup network “${dev.ap_ssid}” is on` : 'Not connected'}</small>
          </span>
          {connected && <Bars rssi={dev.rssi} />}
          <Icon n="chev-r" s={18} w={2} cls="chev" />
        </button>
        <Row icon="search" title="Choose another network" chev onClick={() => setSheet('wifi')} />
      </div>

      <div class="group-t">Device</div>
      <div class="group">
        <Row icon="edit" title="Friendly name" value={dev.friendly} chev onClick={() => setSheet('friendly')} />
        <Row icon="chip" title="Hostname" value={dev.name} chev onClick={() => setSheet('name')} />
        <Row icon="globe" title="Time zone" value={tzName(dev.tz)} chev onClick={() => setSheet('tz')} />
      </div>

      <div class="group-t">Security</div>
      <div class="group">
        <Row icon="lock" title="Web password" sub={dev.auth ? `On · user “${dev.auth_user}”` : 'Ask for a password on new phones'}>
          <Switch on={dev.auth} label="Web password" onChange={(v) => (v ? setSheet('pass') : setDialog('nopass'))} />
        </Row>
        {dev.auth && <Row icon="edit" title="Change password" chev onClick={() => setSheet('pass')} />}
      </div>

      <div class="group-t">Backup &amp; restore</div>
      <div class="group">
        <a class="row" href="/api/codes/export" download="ir-codes.json">
          <span class="ri"><Icon n="download" s={18} /></span>
          <span class="rt"><b>Download code library</b><small>ir-codes.json · {codes.length} codes</small></span>
        </a>
        <label class="row" style={{ cursor: 'pointer' }}>
          <span class="ri"><Icon n="upload" s={18} /></span>
          <span class="rt"><b>Restore from file</b><small>Adds the codes to this box</small></span>
          <input type="file" accept=".json,application/json" class="sr" onChange={restore} />
        </label>
        {prog !== null && <div class="row"><span class="rt"><Progress pct={prog} label="Restoring codes" /></span></div>}
      </div>

      <div class="group-t">Firmware</div>
      <div class="group">
        <Row icon="chip" title={`Version ${dev.version}`} sub={`ESP-IDF ${dev.idf}`} />
        <Row icon="upload" title="Upload update (.ota.bin)" chev onClick={() => setFw(true)} />
      </div>

      <div class="group-t">System</div>
      <div class="group">
        <Row title="IP address" value={<span class="num">{dev.ip || '–'}</span>} />
        <Row title="Uptime" value={<span class="num">{fmtDuration(dev.uptime_s)}</span>} />
        <Row title="Device time" value={<span class="num">{dev.time || 'Not synced'}</span>} />
        <Row title="Free memory" value={<span class="num">{fmtBytes(dev.heap)} · PSRAM {fmtBytes(dev.psram)}</span>} />
        <div class="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px', padding: '14px 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
            <b style={{ fontWeight: 600 }}>Storage</b>
            <span class="muted num">{fmtBytes(dev.fs_used)} of {fmtBytes(dev.fs_total)}</span>
          </div>
          <div class="meter" role="img" aria-label={`Storage ${Math.round(storePct)} percent used`}><i style={{ width: `${storePct}%`, background: 'var(--cool)' }} /></div>
          <span class="muted num" style={{ fontSize: '13px' }}>{dev.codes} / {dev.codes_max} codes</span>
        </div>
        <Row icon="restart" title="Restart box" onClick={() => setDialog('restart')} />
        <Row icon="trash" title="Factory reset" sub="Erases Wi-Fi and settings" cls="danger" onClick={() => setDialog('reset')} />
      </div>

      {sheet === 'wifi' && <WifiSheet dev={dev} onClose={() => setSheet(null)} />}
      {['friendly', 'name', 'tz'].includes(sheet) && <EditSheet what={sheet} dev={dev} refresh={refresh} onClose={() => setSheet(null)} />}
      {sheet === 'pass' && <PasswordSheet dev={dev} onClose={() => setSheet(null)} />}

      {dialog === 'nopass' && (
        <Dialog label="Turn off password" onClose={() => setDialog(null)}>
          <h2>Turn off the password?</h2>
          <p class="muted" style={{ marginBottom: '16px' }}>Anyone on your Wi-Fi will be able to use the remote and change settings.</p>
          <div class="two"><button class="btn" onClick={() => setDialog(null)}>Cancel</button><button class="btn btn-danger solid" onClick={disablePass}>Turn off</button></div>
        </Dialog>
      )}
      {dialog === 'restart' && (
        <Dialog label="Restart" onClose={() => setDialog(null)}>
          <h2>Restart the box?</h2>
          <p class="muted" style={{ marginBottom: '16px' }}>It’s back in about 20 seconds. Nothing is lost.</p>
          <div class="two"><button class="btn" onClick={() => setDialog(null)}>Cancel</button><button class="btn btn-primary" onClick={restart}>Restart</button></div>
        </Dialog>
      )}
      {dialog === 'reset' && (
        <Dialog label="Factory reset" onClose={() => setDialog(null)}>
          <h2>Factory reset?</h2>
          <p class="muted" style={{ marginBottom: '16px' }}>This erases Wi-Fi, ACs and schedules. The box restarts in setup mode.</p>
          <label class="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} /> Keep my remotes</label>
          <div class="two" style={{ marginTop: '12px' }}><button class="btn" onClick={() => setDialog(null)}>Cancel</button><button class="btn btn-danger solid" onClick={reset}>Reset</button></div>
        </Dialog>
      )}
      {restarting && (
        <Restarting
          title={restarting === 'reset' ? 'Resetting…' : 'Restarting…'}
          text={restarting === 'reset' ? `The box restarts in setup mode. Join its Wi-Fi “${dev.ap_ssid || dev.name + '-…'}” to set it up again.` : undefined}
        />
      )}
      {fw && <Firmware dev={dev} onBack={() => setFw(false)} />}
    </main>
  );
}
