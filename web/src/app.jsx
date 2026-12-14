import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { get, post } from './api.js';
import { usePolling } from './hooks.js';
import { toastErr } from './toast.js';
import { Toasts } from './components/Toasts.jsx';
import { Climate } from './components/Climate.jsx';
import { Remotes } from './components/Remotes.jsx';
import { Schedules } from './components/Schedules.jsx';
import { Settings } from './components/Settings.jsx';
import { Learn } from './components/Learn.jsx';

const TABS = [
  ['climate', 'Climate', '❄'],
  ['remotes', 'Remotes', '▦'],
  ['learn', 'Learn', '◉'],
  ['schedules', 'Schedules', '⏱'],
  ['settings', 'Settings', '⚙'],
];

const hashTab = () => location.hash.replace('#', '') || 'climate';

export function App() {
  const [tab, setTab] = useState(hashTab());
  const [state, setState] = useState(null);
  const [online, setOnline] = useState(true);
  const [codes, setCodes] = useState([]);
  const [protocols, setProtocols] = useState([]);
  const [presets, setPresets] = useState({ devices: [], ac_brands: [] });
  // While the user is changing an AC, polled state must not overwrite the optimistic UI.
  const holdAc = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const s = await get('/api/state');
      setOnline(true);
      setState((prev) => (prev && Date.now() < holdAc.current ? { ...s, acs: prev.acs } : s));
    } catch (e) {
      setOnline(false);
      throw e;
    }
  }, []);
  usePolling(refresh, 3000);

  const reloadCodes = useCallback(() => get('/api/codes').then((c) => setCodes(Array.isArray(c) ? c : [])).catch(toastErr), []);

  useEffect(() => {
    reloadCodes();
    get('/api/protocols').then((p) => setProtocols(Array.isArray(p) ? p : [])).catch(toastErr);
    get('/presets.json').then((p) => p && setPresets({ devices: p.devices || [], ac_brands: p.ac_brands || [] })).catch(() => {});
    const onHash = () => setTab(hashTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (state && state.device) document.title = state.device.friendly || 'IR Remote';
  }, [state && state.device && state.device.friendly]);

  // Optimistic local AC change (no request).
  const acLocal = useCallback((idx, patch) => {
    holdAc.current = Date.now() + 2500;
    setState((s) => s && { ...s, acs: s.acs.map((a) => (a.idx === idx ? { ...a, state: { ...a.state, ...patch } } : a)) });
  }, []);

  // POST /api/ac with an optimistic update; the reply carries the authoritative unit state.
  const acSend = useCallback(
    async (idx, body) => {
      const { toggle, resend, ...patch } = body;
      acLocal(idx, patch);
      try {
        const r = await post('/api/ac', { idx, ...body });
        holdAc.current = Date.now() + 800;
        if (r && r.ac) setState((s) => s && { ...s, acs: s.acs.map((a) => (a.idx === idx ? r.ac : a)) });
      } catch (e) {
        toastErr(e);
        holdAc.current = 0;
        refresh().catch(() => {});
      }
    },
    [acLocal, refresh]
  );

  const go = (t) => {
    location.hash = t;
    setTab(t);
  };

  const hasRx = !!(state && state.has_rx);
  const tabs = TABS.filter(([k]) => k !== 'learn' || hasRx);
  const cur = tabs.some(([k]) => k === tab) ? tab : 'climate';
  const props = { state, refresh, codes, reloadCodes, protocols, presets };

  return (
    <>
      <header class="top">
        <h1>{(state && state.device && state.device.friendly) || 'IR Remote'}</h1>
        <span class={'dot' + (online ? ' ok' : '')} title={online ? 'Connected' : 'Offline'} />
      </header>
      <main>
        {!state && online && <p class="muted center">Loading…</p>}
        {!online && <p class="banner">Device unreachable, retrying…</p>}
        {state && cur === 'climate' && <Climate {...props} acSend={acSend} acLocal={acLocal} />}
        {state && cur === 'remotes' && <Remotes {...props} />}
        {state && cur === 'learn' && <Learn {...props} />}
        {state && cur === 'schedules' && <Schedules {...props} />}
        {state && cur === 'settings' && <Settings {...props} />}
      </main>
      <nav class="bottom">
        {tabs.map(([k, label, icon]) => (
          <button key={k} class={k === cur ? 'on' : ''} onClick={() => go(k)}>
            <span class="ico">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
      <Toasts />
    </>
  );
}
