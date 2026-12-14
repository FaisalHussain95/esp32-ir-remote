import { useState } from 'preact/hooks';
import { get, post, saveCode } from '../api.js';
import { toast, toastErr, toastOk } from '../toast.js';
import { Field, Select, Text, fmtBytes, fmtDuration } from './ui.jsx';

const TZS = [
  ['UTC0', 'UTC'],
  ['PKT-5', 'Pakistan (PKT, UTC+5)'],
  ['IST-5:30', 'India (IST, UTC+5:30)'],
  ['<+06>-6', 'Bangladesh (UTC+6)'],
  ['<+04>-4', 'UAE / Oman (UTC+4)'],
  ['<+03>-3', 'Saudi Arabia / Turkey (UTC+3)'],
  ['EET-2EEST,M3.5.0/3,M10.5.0/4', 'Eastern Europe (EET/EEST)'],
  ['CET-1CEST,M3.5.0,M10.5.0/3', 'Central Europe, Paris (CET/CEST)'],
  ['GMT0BST,M3.5.0/1,M10.5.0', 'UK / Ireland (GMT/BST)'],
  ['EST5EDT,M3.2.0,M11.1.0', 'US Eastern'],
  ['CST6CDT,M3.2.0,M11.1.0', 'US Central'],
  ['MST7MDT,M3.2.0,M11.1.0', 'US Mountain'],
  ['PST8PDT,M3.2.0,M11.1.0', 'US Pacific'],
  ['CST-8', 'China (CST, UTC+8)'],
  ['JST-9', 'Japan (JST, UTC+9)'],
  ['AEST-10AEDT,M10.1.0,M4.1.0/3', 'Australia East (Sydney)'],
];

// After OTA / restart: wait for the device to come back, then reload the page.
function waitAndReload(msg) {
  toast(msg);
  const t0 = Date.now();
  const poll = () =>
    fetch('/api/state', { cache: 'no-store' })
      .then((r) => (r.ok || r.status === 401 ? location.reload() : Promise.reject()))
      .catch(() => (Date.now() - t0 < 120000 ? setTimeout(poll, 2000) : location.reload()));
  setTimeout(poll, 6000);
}

function Wifi({ dev }) {
  const [nets, setNets] = useState(null);
  const [ssid, setSsid] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const scan = async () => {
    setBusy(true);
    try {
      setNets(await get('/api/wifi/scan'));
    } catch (e) {
      toastErr(e);
    }
    setBusy(false);
  };
  const connect = async () => {
    try {
      await post('/api/wifi', { ssid, password: pass });
      toastOk(`Connecting to ${ssid}… the device may get a new IP address (try http://${dev.name}.local)`);
    } catch (e) {
      toastErr(e);
    }
  };
  const forget = async () => {
    if (!confirm('Forget the Wi-Fi network? The device will start its setup access point.')) return;
    post('/api/wifi/forget').then(() => toastOk('Wi-Fi forgotten')).catch(toastErr);
  };
  return (
    <div class="card">
      <h3>Wi-Fi</h3>
      <p class="muted small">
        {dev.ssid ? `Connected to ${dev.ssid} · ${dev.ip} · ${dev.rssi} dBm` : 'Not connected'}
        {dev.ap ? ` · setup AP "${dev.ap_ssid}" active` : ''}
      </p>
      <button class="wide" disabled={busy} onClick={scan}>{busy ? 'Scanning…' : 'Scan networks'}</button>
      {nets && (
        <div class="list">
          {nets.length === 0 && <p class="muted">No networks found.</p>}
          {nets.map((n) => (
            <button key={n.ssid} class={'list-item row' + (n.ssid === ssid ? ' on' : '')} onClick={() => setSsid(n.ssid)}>
              <span class="grow">{n.secure ? '🔒 ' : ''}{n.ssid}</span>
              <small>{n.rssi} dBm</small>
            </button>
          ))}
        </div>
      )}
      <Field label="Network (SSID)"><Text value={ssid} onInput={setSsid} maxLength={32} /></Field>
      <Field label="Password"><input type="password" value={pass} maxLength={64} onInput={(e) => setPass(e.currentTarget.value)} /></Field>
      <div class="actions">
        <button class="danger" onClick={forget}>Forget</button>
        <span class="grow" />
        <button class="primary" disabled={!ssid} onClick={connect}>Connect</button>
      </div>
    </div>
  );
}

function DeviceSettings({ dev, refresh }) {
  const known = TZS.some(([v]) => v === dev.tz);
  const [name, setName] = useState(dev.name);
  const [friendly, setFriendly] = useState(dev.friendly);
  const [tzSel, setTzSel] = useState(known ? dev.tz : 'custom');
  const [tz, setTz] = useState(dev.tz);
  const save = async () => {
    const t = tzSel === 'custom' ? tz.trim() : tzSel;
    if (!/^[a-z0-9-]{1,31}$/i.test(name)) return toastErr('Host name: letters, digits and dashes only');
    try {
      await post('/api/settings', { name, friendly, tz: t });
      toastOk('Saved');
      refresh().catch(() => {});
    } catch (e) {
      toastErr(e);
    }
  };
  return (
    <div class="card">
      <h3>Device</h3>
      <Field label="Display name"><Text value={friendly} onInput={setFriendly} maxLength={47} /></Field>
      <Field label="Host name" hint={`http://${name}.local`}><Text value={name} onInput={setName} maxLength={31} /></Field>
      <Field label="Time zone">
        <Select value={tzSel} options={[...TZS, ['custom', 'Custom POSIX TZ…']]} onChange={setTzSel} />
      </Field>
      {tzSel === 'custom' && (
        <Field label="POSIX TZ string" hint='e.g. "CET-1CEST,M3.5.0,M10.5.0/3"'><Text value={tz} onInput={setTz} maxLength={63} /></Field>
      )}
      <div class="actions"><span class="grow" /><button class="primary" onClick={save}>Save</button></div>
    </div>
  );
}

function Security({ dev }) {
  const [user, setUser] = useState(dev.auth_user || 'admin');
  const [pass, setPass] = useState('');
  const save = async () => {
    if (!pass && dev.auth && !confirm('An empty password disables the login. Continue?')) return;
    try {
      await post('/api/settings', { auth_user: user, auth_pass: pass });
      toastOk(pass ? 'Password set: the browser will ask for it' : 'Login disabled');
      if (pass) setTimeout(() => location.reload(), 1200);
    } catch (e) {
      toastErr(e);
    }
  };
  return (
    <div class="card">
      <h3>Web password</h3>
      <p class="muted small">{dev.auth ? `Login enabled for "${dev.auth_user}".` : 'No password: anyone on the network can use this page.'}</p>
      <div class="row2">
        <Field label="User"><Text value={user} onInput={setUser} maxLength={31} autocomplete="username" /></Field>
        <Field label="Password" hint="Empty disables the login"><input type="password" value={pass} maxLength={63} autocomplete="new-password" onInput={(e) => setPass(e.currentTarget.value)} /></Field>
      </div>
      <div class="actions"><span class="grow" /><button class="primary" disabled={!user} onClick={save}>Save</button></div>
    </div>
  );
}

function Backup({ reloadCodes }) {
  const [prog, setProg] = useState(null);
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
    setProg([0, list.length]);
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
      setProg([ok + fail, list.length]);
    }
    setProg(null);
    reloadCodes();
    (fail ? toastErr : toastOk)(`Restored ${ok} codes${fail ? `, ${fail} failed` : ''}`);
  };
  return (
    <div class="card">
      <h3>Backup</h3>
      <p class="muted small">Download all remote buttons as JSON, or restore them (added to the current library).</p>
      <div class="row2">
        <a class="btn" href="/api/codes/export" download="ir-codes.json">⬇ Download backup</a>
        <label class="btn">⬆ Restore…<input type="file" accept=".json,application/json" hidden onChange={restore} /></label>
      </div>
      {prog && <div class="progress"><div style={{ width: `${(prog[0] / prog[1]) * 100}%` }} /></div>}
    </div>
  );
}

function Firmware({ dev }) {
  const [file, setFile] = useState(null);
  const [pct, setPct] = useState(null);
  const upload = () => {
    if (!file) return;
    if (/factory/i.test(file.name) && !confirm('This looks like a factory image. Upload the .ota.bin instead. Continue anyway?')) return;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/ota');
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && setPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status === 401) return location.reload();
      if (xhr.status === 200) {
        setPct(100);
        waitAndReload('Update installed, restarting…');
      } else {
        setPct(null);
        let m = `HTTP ${xhr.status}`;
        try {
          m = JSON.parse(xhr.responseText).error || m;
        } catch {}
        toastErr(m);
      }
    };
    xhr.onerror = () => {
      setPct(null);
      toastErr('Upload failed');
    };
    setPct(0);
    xhr.send(file);
  };
  return (
    <div class="card">
      <h3>Firmware update</h3>
      <p class="muted small">Current version {dev.version} (ESP-IDF {dev.idf}). Choose the <b>.ota.bin</b> from a release.</p>
      <input type="file" accept=".bin,application/octet-stream" onChange={(e) => setFile(e.currentTarget.files[0] || null)} />
      {pct !== null && <div class="progress"><div style={{ width: `${pct}%` }} /></div>}
      {pct !== null && <p class="muted small center">{pct < 100 ? `Uploading ${pct}%` : 'Restarting…'}</p>}
      <div class="actions"><span class="grow" /><button class="primary" disabled={!file || pct !== null} onClick={upload}>Update</button></div>
    </div>
  );
}

function System({ dev, refresh }) {
  const [keep, setKeep] = useState(true);
  const restart = () => confirm('Restart the device?') && post('/api/restart').then(() => waitAndReload('Restarting…')).catch(toastErr);
  const reset = () => {
    if (!confirm(`Factory reset: erase Wi-Fi, settings, AC units and schedules${keep ? '' : ' AND all remote buttons'}?`)) return;
    post('/api/factory_reset', { confirm: true, keep_codes: keep }).then(() => waitAndReload('Resetting… reconnect to the setup Wi-Fi if needed')).catch(toastErr);
  };
  const rows = [
    ['Version', dev.version],
    ['IP address', dev.ip || '–'],
    ['Wi-Fi', dev.ssid ? `${dev.ssid} (${dev.rssi} dBm)` : '–'],
    ['Uptime', fmtDuration(dev.uptime_s)],
    ['Time', dev.time || 'not synced'],
    ['Free heap', fmtBytes(dev.heap)],
    ['Free PSRAM', fmtBytes(dev.psram)],
    ['Storage', `${fmtBytes(dev.fs_used)} / ${fmtBytes(dev.fs_total)}`],
    ['Buttons', `${dev.codes} / ${dev.codes_max}`],
  ];
  return (
    <div class="card">
      <h3>System</h3>
      <table class="info">
        <tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody>
      </table>
      <div class="actions">
        <button onClick={() => refresh().catch(() => {})}>Refresh</button>
        <span class="grow" />
        <button onClick={restart}>Restart</button>
      </div>
      <hr />
      <label class="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} /> Keep remote buttons</label>
      <button class="wide danger" onClick={reset}>Factory reset</button>
    </div>
  );
}

export function Settings({ state, refresh, reloadCodes }) {
  const dev = state.device;
  return (
    <section>
      <Wifi dev={dev} />
      <DeviceSettings dev={dev} refresh={refresh} />
      <Security dev={dev} />
      <Backup reloadCodes={reloadCodes} />
      <Firmware dev={dev} />
      <System dev={dev} refresh={refresh} />
    </section>
  );
}
