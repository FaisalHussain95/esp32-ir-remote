import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk, sent } from '../toast.js';
import { Icon } from './icons.jsx';
import { SubPage, Field, Input, Chip, Banner, Hero, Progress, Tips } from './ui.jsx';

const KEY = 'findac_i';
const NAMES = ['Living room', 'Bedroom', 'Drawing room', 'Lounge', 'Kids’ room'];

// Find my AC: sends "power on · Cool 24° · fan Auto" with each AC protocol in turn.
// Protocols named in presets ac_brands come first (the most common brands), then the rest.
// Progress is remembered, so closing and reopening resumes at the same protocol.
export function FindMyAcWizard({ idx, name: name0, protocols, brands, onClose, onSaved, onPickBrand }) {
  const list = useMemo(() => {
    const ac = protocols.filter((p) => p.ac).map((p) => p.name).sort();
    const first = [];
    brands.forEach((b) => ac.includes(b.protocol) && !first.includes(b.protocol) && first.push(b.protocol));
    return [...first, ...ac.filter((p) => !first.includes(p))];
  }, [protocols, brands]);
  const saved = Number(sessionStorage.getItem(KEY) || 0);
  const [step, setStep] = useState(1); // 1 tips · 2 trying · 3 found · 0 no luck
  const [i, setI] = useState(saved < list.length ? saved : 0);
  const [sending, setSending] = useState(false);
  const [misses, setMisses] = useState(0);
  const [name, setName] = useState(name0 || '');
  const [busy, setBusy] = useState(false);
  const again = useRef(null);
  const proto = list[i];
  const brandNames = brands.filter((b) => b.protocol === proto).map((b) => b.brand.replace(/\s*\(.*\)$/, ''));
  const title = brandNames[0] || proto;

  const send = async (p = proto, body = { power: true, mode: 'cool', temp: 24, fan: 'auto' }) => {
    if (!p) return;
    setSending(true);
    try {
      await post('/api/ac/try', { protocol: p, ...body });
    } catch (e) {
      toastErr(`${p}: ${e.message}`);
    }
    setSending(false);
  };

  // Each try sends once, then repeats once after 1.5 s in case the first was missed.
  useEffect(() => {
    clearTimeout(again.current);
    if (step !== 2 || !proto) return;
    sessionStorage.setItem(KEY, String(i));
    send();
    again.current = setTimeout(() => send(), 1500);
    return () => clearTimeout(again.current);
  }, [step, i]);

  const next = () => {
    setMisses(misses + 1);
    if (i + 1 >= list.length) {
      setStep(0);
      sessionStorage.removeItem(KEY);
    } else setI(i + 1);
  };

  const found = () => {
    clearTimeout(again.current);
    setStep(3);
  };

  const save = async () => {
    setBusy(true);
    try {
      await post('/api/ac/config', { idx, name: name.trim(), protocol: proto, model: null });
      sessionStorage.removeItem(KEY);
      toastOk(`${name.trim()} saved`);
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
      setBusy(false);
    }
  };

  const stepNo = step === 0 ? 2 : step;
  const right = <span class="faint num" style={{ fontSize: '14px', paddingRight: '4px' }}>Step {stepNo} of 3</span>;

  return (
    <SubPage full close title="Find my AC" onBack={onClose} right={right}>
      {!list.length ? (
        <div class="flow"><p class="muted">Loading the protocol list…</p></div>
      ) : step === 1 ? (
        <div class="flow">
          <Hero icon="target" />
          <div>
            <h1 style={{ marginBottom: '8px' }}>Point the box at your AC</h1>
            <p class="muted">We’ll send a “turn on” signal in each brand’s language, one at a time. You tell us when your AC answers.</p>
          </div>
          <Tips items={[
            ['ac', <>Turn the AC <b>off</b> with its own remote first</>],
            ['target', 'Keep the box within 5 m, nothing in between'],
            ['bell', 'Listen for a beep — that’s the sign'],
          ]} />
          <span class="sp" />
          {i > 0 && <p class="muted center" style={{ fontSize: '14px' }}>Resuming at {i + 1} of {list.length}.</p>}
          <button class="btn btn-primary btn-lg btn-block" onClick={() => setStep(2)}>{i > 0 ? 'Continue searching' : 'Start searching'}</button>
        </div>
      ) : step === 2 ? (
        <div class="flow">
          <div class="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px', padding: '24px 16px' }}>
            <Hero icon="signal" card={false} small />
            <div class="center" aria-live="polite">
              <p class="eyebrow num">Trying {i + 1} of {list.length}</p>
              <p style={{ fontSize: '22px', fontWeight: 700, marginTop: '4px' }}>{title}</p>
              <p class="muted num" style={{ fontSize: '14px' }}>Protocol {proto} · {sending ? 'sending…' : 'sent just now'}</p>
            </div>
            <div style={{ width: '100%' }}><Progress pct={((i + 1) / list.length) * 100} label="Brands tried" /></div>
          </div>
          {misses >= 10 && misses % 10 < 3 && (
            <Banner kind="info" title="Still nothing?">Move the box closer and make sure the AC was off before each try.</Banner>
          )}
          <h1 class="center" style={{ fontSize: '24px' }}>Did your AC beep or turn on?</h1>
          <span class="sp" />
          <div class="stack" style={{ gap: '12px' }}>
            <button class="btn btn-ok btn-lg btn-block" style={{ minHeight: '68px' }} onClick={found}><Icon n="check" s={22} w={2.2} />It beeped / turned on!</button>
            <button class="btn btn-lg btn-block" style={{ minHeight: '68px' }} disabled={sending} onClick={next}>Nothing, try next<Icon n="chev-r" s={20} /></button>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <button class="link-btn" disabled={sending} onClick={() => send()}><Icon n="resend" s={18} />Send again</button>
              <button class="link-btn" onClick={onClose}>Pause</button>
            </div>
          </div>
        </div>
      ) : step === 3 ? (
        <div class="flow">
          <div class="center" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', padding: '16px 0 4px' }}>
            <Hero icon="check" kind="ok" card={false} small />
            <h1 style={{ marginTop: '8px', overflowWrap: 'anywhere' }}>Found it: {proto}</h1>
            {brandNames.length > 0 && <p class="muted">Works with most {brandNames.join(' and ')} ACs.</p>}
          </div>
          <Field label="Name this AC">
            <Input value={name} onInput={setName} maxLength={23} placeholder="Bedroom" />
          </Field>
          <div class="chips" role="group" aria-label="Name suggestions">
            {NAMES.map((n) => <Chip key={n} toggle={false} on={name === n} label={n} onClick={() => setName(n)} />)}
          </div>
          <Banner kind="info">Quick check: tap <b style={{ display: 'inline' }}>Test: turn off</b>. If the AC turns off, you’re all set.</Banner>
          <span class="sp" />
          <div class="stack" style={{ gap: '10px' }}>
            <button class="btn btn-block" disabled={sending} onClick={() => send(proto, { power: false }).then(() => sent('AC off'))}><Icon n="power" s={20} />Test: turn off</button>
            <button class="btn btn-primary btn-lg btn-block" disabled={busy || !name.trim()} onClick={save}>Save AC</button>
            <button class="link-btn" style={{ alignSelf: 'center' }} onClick={() => { setStep(2); next(); }}>Not right? Keep searching</button>
          </div>
        </div>
      ) : (
        <div class="flow">
          <Hero icon="alert" kind="warn" />
          <div>
            <h1 style={{ fontSize: '26px', lineHeight: 1.2, marginBottom: '8px' }}>No luck with all {list.length} brands</h1>
            <p class="muted">That happens with some newer models. A few things usually help:</p>
          </div>
          <Tips items={[
            ['target', 'Move the box closer and try again'],
            ['ac', <>Make sure the AC was <b>off</b> before each try</>],
            ['file', 'Have a Flipper Zero file for this AC? Import its buttons in Remotes'],
          ]} />
          <span class="sp" />
          <div class="stack" style={{ gap: '10px' }}>
            <button class="btn btn-primary btn-lg btn-block" onClick={() => { setI(0); setMisses(0); setStep(2); }}><Icon n="resend" s={20} />Try again</button>
            <button class="btn btn-block" onClick={onPickBrand}>Pick the brand myself</button>
            <button class="link-btn" style={{ alignSelf: 'center' }} onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </SubPage>
  );
}
