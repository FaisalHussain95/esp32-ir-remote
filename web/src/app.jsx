import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { get, post } from './api.js';
import { usePolling } from './hooks.js';
import { toastErr, sent } from './toast.js';
import { Icon } from './components/icons.jsx';
import { Toasts } from './components/Toasts.jsx';
import { Climate } from './components/Climate.jsx';
import { Remotes } from './components/Remotes.jsx';
import { Schedules } from './components/Schedules.jsx';
import { Settings } from './components/Settings.jsx';
import { Learn } from './components/Learn.jsx';
import { Setup } from './components/Setup.jsx';

const TABS = [
  ['climate', 'Climate', 'thermo'],
  ['remotes', 'Remotes', 'remote'],
  ['learn', 'Learn', 'signal'],
  ['schedules', 'Schedules', 'clock'],
  ['settings', 'Settings', 'sliders'],
];
const hashTab = () => location.hash.replace('#', '') || 'climate';

// "Mon 2026-12-14 21:42" → "21:42"
const clockOf = (dev) => (dev && dev.time ? dev.time.split(' ').pop() : '');

export function App() {
  const [tab, setTab] = useState(hashTab());
  const [state, setState] = useState(null);
  const [conn, setConn] = useState('ok'); // ok | recon | back
  const [codes, setCodes] = useState(null);
  const [protocols, setProtocols] = useState([]);
  const [presets, setPresets] = useState({ devices: [], ac_brands: [] });
  // First-time setup is decided once, from the first state (so it stays up while the box joins Wi-Fi).
  const [setup, setSetup] = useState(null);
  // A control the user just touched is locked for 2 s so an older poll can't snap it back.
  const holdAc = useRef(0);
  const misses = useRef(0);

  const refresh = useCallback(async () => {
    const s = await get('/api/state');
    setState((prev) => (prev && Date.now() < holdAc.current ? { ...s, acs: prev.acs } : s));
    return s;
  }, []);

  // Poll every 3 s; after 2 misses show "Reconnecting…" and back off 3 → 6 → 12 → 15 s.
  usePolling(async () => {
    try {
      await refresh();
      if (misses.current >= 2) {
        setConn('back');
        setTimeout(() => setConn((c) => (c === 'back' ? 'ok' : c)), 1500);
      }
      misses.current = 0;
      return 3000;
    } catch {
      misses.current++;
      if (misses.current >= 2) setConn('recon');
      return Math.min(15000, 3000 * 2 ** (misses.current - 1));
    }
  });

  const reloadCodes = useCallback(() => get('/api/codes').then((c) => setCodes(Array.isArray(c) ? c : [])).catch(toastErr), []);

  useEffect(() => {
    reloadCodes();
    get('/api/protocols').then((p) => setProtocols(Array.isArray(p) ? p : [])).catch(() => {});
    get('/presets.json').then((p) => p && setPresets({ devices: p.devices || [], ac_brands: p.ac_brands || [] })).catch(() => {});
    const onHash = () => setTab(hashTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const friendly = (state && state.device && state.device.friendly) || 'IR Remote';
  useEffect(() => {
    document.title = friendly;
  }, [friendly]);

  // Optimistic local AC change (no request).
  const acLocal = useCallback((idx, patch) => {
    holdAc.current = Date.now() + 2000;
    setState((s) => s && { ...s, acs: s.acs.map((a) => (a.idx === idx ? { ...a, state: { ...a.state, ...patch } } : a)) });
  }, []);

  // POST /api/ac with an optimistic update. On failure: revert to the last confirmed state,
  // error toast with Retry. Never silent.
  const acSend = useCallback(
    async (idx, body, what) => {
      const { toggle, resend, ...patch } = body;
      acLocal(idx, patch);
      try {
        const r = await post('/api/ac', { idx, ...body });
        holdAc.current = Date.now() + 600;
        if (r && r.ac) setState((s) => s && { ...s, acs: s.acs.map((a) => (a.idx === idx ? r.ac : a)) });
        sent(what);
        return true;
      } catch (e) {
        holdAc.current = 0;
        refresh().catch(() => {});
        toastErr(e.message === 'Device unreachable' ? 'Couldn’t reach the remote box' : e, { label: 'Retry', fn: () => acSend(idx, body, what) });
        return false;
      }
    },
    [acLocal, refresh]
  );

  const go = (t) => {
    location.hash = t;
    setTab(t);
  };

  const dev = state && state.device;
  useEffect(() => {
    if (dev && setup === null) setSetup(!!dev.ap && !dev.ip && sessionStorage.getItem('skip_setup') !== '1');
  }, [dev, setup]);
  const showSetup = setup !== null ? setup : !!dev && !!dev.ap && !dev.ip && sessionStorage.getItem('skip_setup') !== '1';
  if (showSetup) {
    return (
      <div class="ir app">
        <Setup state={state} refresh={refresh} onSkip={() => { sessionStorage.setItem('skip_setup', '1'); setSetup(false); }} />
        <Toasts />
      </div>
    );
  }

  const hasRx = !!(state && state.has_rx);
  const tabs = TABS.filter(([k]) => k !== 'learn' || hasRx);
  const cur = tabs.some(([k]) => k === tab) ? tab : 'climate';
  const props = { state, refresh, codes: codes || [], codesLoaded: codes !== null, reloadCodes, protocols, presets };

  return (
    <div class="ir app">
      <div class="col">
      <header class="topbar">
        <span class="name">{friendly}</span>
        <span class={'conn' + (conn === 'recon' ? ' recon' : '')} role="img" aria-label={conn === 'recon' ? 'Reconnecting' : 'Online'} />
        <span class="clock num">{clockOf(dev)}</span>
      </header>
      {conn !== 'ok' && (
        <div class={'offline' + (conn === 'back' ? ' back' : '')} role="status">
          <Icon n={conn === 'back' ? 'check' : 'wifi'} s={18} />
          {conn === 'back' ? 'Back online' : 'Reconnecting to the box…'}
        </div>
      )}
      {!state ? (
        <main class="screen" aria-busy="true">
          <div class="page-h"><div class="sk" style={{ height: '28px', width: '40%' }} /></div>
          <div class="stack">
            <div class="sk" style={{ height: '120px' }} />
            <div class="sk" style={{ height: '84px' }} />
            <div class="sk" style={{ height: '44px' }} />
          </div>
        </main>
      ) : (
        <>
          {cur === 'climate' && <Climate {...props} acSend={acSend} acLocal={acLocal} />}
          {cur === 'remotes' && <Remotes {...props} />}
          {cur === 'learn' && <Learn {...props} />}
          {cur === 'schedules' && <Schedules {...props} />}
          {cur === 'settings' && <Settings {...props} />}
        </>
      )}
      </div>
      <nav class={'tabbar' + (tabs.length === 5 ? ' five' : '')} aria-label="Main">
        {tabs.map(([k, label, icon]) => (
          <button key={k} class={'tab' + (k === cur ? ' on' : '')} aria-current={k === cur ? 'page' : undefined} onClick={() => go(k)}>
            <span class="pill"><Icon n={icon} /></span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <Toasts />
    </div>
  );
}
