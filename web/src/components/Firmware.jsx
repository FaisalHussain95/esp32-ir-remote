import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { SubPage, Banner, Progress, Dialog, Steps } from './ui.jsx';
import { fmtBytes } from './ui.jsx';

// After an update / restart: wait until the box drops off and comes back, then reload.
export function Restarting({ title = 'Restarting…', text, ota }) {
  const [phase, setPhase] = useState('restart'); // restart → reconnect
  const down = useRef(false);
  useEffect(() => {
    const t0 = Date.now();
    let timer;
    const poll = async () => {
      try {
        const r = await fetch('/api/state', { cache: 'no-store' });
        if ((r.ok || r.status === 401) && (down.current || Date.now() - t0 > 20000)) return location.reload();
      } catch {
        down.current = true;
        setPhase('reconnect');
      }
      if (Date.now() - t0 > 6000) setPhase('reconnect');
      timer = setTimeout(poll, Date.now() - t0 > 120000 ? 5000 : 2000);
    };
    timer = setTimeout(poll, 2500);
    return () => clearTimeout(timer);
  }, []);
  const items = [
    ...(ota ? [['Uploaded', 'done'], ['Verified', 'done']] : []),
    ['Restarting the box', phase === 'restart' ? 'now' : 'done'],
    ['Reconnecting', phase === 'reconnect' ? 'now' : 'todo'],
  ];
  return (
    <Dialog label="Restarting" solid onClose={() => {}}>
      <div class="spin" style={{ width: '48px', height: '48px', marginBottom: '18px' }} />
      <h2>{title}</h2>
      <p class="muted" style={{ marginBottom: '20px' }}>{text || 'We’ll reconnect automatically, in about 20 seconds.'}</p>
      <Steps items={items} />
    </Dialog>
  );
}

// Browser OTA: POST the raw .ota.bin to /api/ota with upload progress.
export function Firmware({ dev, onBack }) {
  const [file, setFile] = useState(null);
  const [pct, setPct] = useState(null);
  const [eta, setEta] = useState('');
  const [err, setErr] = useState('');
  const [restart, setRestart] = useState(false);
  const xhr = useRef(null);

  const pick = (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!f) return;
    setErr(/factory/i.test(f.name) ? 'This looks like a factory image: choose the .ota.bin file instead.' : '');
    setFile(f);
    setPct(null);
  };

  const upload = () => {
    const x = new XMLHttpRequest();
    xhr.current = x;
    const t0 = Date.now();
    x.open('POST', '/api/ota');
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      setPct((e.loaded / e.total) * 100);
      const rate = e.loaded / Math.max(1, (Date.now() - t0) / 1000);
      const left = Math.round((e.total - e.loaded) / Math.max(1, rate));
      setEta(`${fmtBytes(e.loaded)} of ${fmtBytes(e.total)}${e.loaded > 0 && left > 0 ? ` · about ${left} s left` : ''}`);
    };
    x.onload = () => {
      xhr.current = null;
      if (x.status === 401) return location.reload();
      if (x.status === 200) {
        setPct(100);
        setEta('Done');
        setRestart(true);
        return;
      }
      let m = `Upload failed (HTTP ${x.status})`;
      try {
        m = JSON.parse(x.responseText).error || m;
      } catch {}
      setPct(null);
      setErr(m);
    };
    x.onerror = () => {
      xhr.current = null;
      setPct(null);
      setErr('Upload failed: the connection dropped. Try again.');
    };
    x.onabort = () => {
      xhr.current = null;
      setPct(null);
    };
    setErr('');
    setPct(0);
    setEta('Starting…');
    x.send(file);
  };

  const uploading = pct !== null;
  const ver = file && (file.name.match(/(\d+\.\d+\.\d+[\w.-]*?)(?:\.ota)?\.bin$/) || [])[1];

  return (
    <SubPage title="Firmware" onBack={uploading ? undefined : onBack} conn={<span class={'conn' + (restart ? ' recon' : '')} role="img" aria-label={restart ? 'Reconnecting' : 'Online'} />}>
      <div class="stack">
        <div class="card tight" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <span class="tile-ic" style={{ margin: 0 }}><Icon n="chip" /></span>
          <div class="rt"><b>Current version</b><small class="num">{dev.version} · ESP32-S3 · IDF {dev.idf}</small></div>
        </div>

        {!file ? (
          <div class="card stack" style={{ gap: '14px' }}>
            <p class="muted">Download <b>ir-remote-…ota.bin</b> from the latest release, then choose it here. Your remotes, ACs and schedules are kept.</p>
            <label class="btn btn-primary btn-block"><Icon n="upload" s={20} />Choose .ota.bin<input type="file" accept=".bin,application/octet-stream" class="sr" onChange={pick} /></label>
          </div>
        ) : (
          <div class="card stack" style={{ gap: '14px' }}>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <span class="tile-ic" style={{ margin: 0, color: 'var(--cool)' }}><Icon n="upload" /></span>
              <div class="rt"><b class="num">{file.name}</b><small class="num">{fmtBytes(file.size)}</small></div>
              {!uploading && <label class="link-btn accent">Change<input type="file" accept=".bin,application/octet-stream" class="sr" onChange={pick} /></label>}
            </div>
            {uploading && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '8px' }}>
                  <b>{pct < 100 ? 'Uploading…' : 'Uploaded'}</b><span class="num muted">{Math.round(pct)}%</span>
                </div>
                <Progress pct={pct} label="Upload progress" />
                <p class="muted num" style={{ fontSize: '13px', marginTop: '8px' }}>{eta}</p>
              </div>
            )}
            {!uploading && <button class="btn btn-primary btn-block" onClick={upload}>Install update</button>}
          </div>
        )}

        {err && <Banner kind="err" title="Update not installed">{err}</Banner>}
        <Banner title="Keep this page open">Your remotes, ACs and schedules are kept. The box restarts by itself when done.</Banner>
        {uploading && pct < 100 && <button class="btn btn-block" onClick={() => xhr.current && xhr.current.abort()}>Cancel upload</button>}
      </div>
      {restart && <Restarting ota text={`${ver ? `Version ${ver}` : 'The update'} is installed. We’ll reconnect automatically, in about 20 seconds.`} />}
    </SubPage>
  );
}
