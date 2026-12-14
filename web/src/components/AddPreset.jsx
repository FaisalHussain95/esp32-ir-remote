import { useEffect, useMemo, useState } from 'preact/hooks';
import { saveCode, testCode } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Icon } from './icons.jsx';
import { Banner, Badge, Field, Input, Progress, Row } from './ui.jsx';
import { deviceIcon } from '../devices.js';

const uniq = (a) => [...new Set(a)].sort((x, y) => x.localeCompare(y));
const plural = (c) => (/s$/i.test(c) ? c : c + 's');

// From presets: category → brand → models (cards with confidence badges and "Test power").
export function AddPreset({ device, presets, onSaved, onClose, setTitle, back, other }) {
  const all = presets.devices || [];
  const [cat, setCat] = useState(null);
  const [brand, setBrand] = useState(null);
  const [tested, setTested] = useState(-1);
  const [devName, setDevName] = useState(device || '');
  const [progress, setProgress] = useState(null);

  const cats = useMemo(() => uniq(all.map((p) => p.category)), [all]);
  const brands = useMemo(() => uniq(all.filter((p) => p.category === cat).map((p) => p.brand)), [all, cat]);
  const models = useMemo(() => all.map((p, i) => ({ ...p, i })).filter((p) => p.category === cat && p.brand === brand), [all, cat, brand]);

  // Header title + back button follow the current level.
  useEffect(() => {
    setTitle(brand ? `${brand} ${plural(cat)}` : cat ? plural(cat) : 'From presets');
    back.current = brand ? () => { setBrand(null); setTested(-1); } : cat && cats.length > 1 ? () => setCat(null) : null;
    return () => {
      back.current = null;
    };
  }, [cat, brand]);
  useEffect(() => {
    if (cats.length === 1 && !cat) setCat(cats[0]);
  }, [cats]);

  const body = (p, b, dev) => ({ name: b.name, device: dev, protocol: p.protocol, value: b.value, bits: p.bits, repeat: p.repeat || 0 });
  const powerOf = (p) => p.buttons.find((b) => /^power$/i.test(b.name)) || p.buttons.find((b) => /power|^on$/i.test(b.name)) || p.buttons[0];

  const test = async (p) => {
    try {
      await testCode(body(p, powerOf(p), 'test'));
      setTested(p.i);
      if (!device) setDevName(`${p.brand} ${p.category}`.slice(0, 23));
    } catch (e) {
      toastErr(e);
    }
  };

  const saveAll = async (p) => {
    const dev = devName.trim();
    let ok = 0, fail = 0;
    setProgress(0);
    for (const b of p.buttons) {
      try {
        await saveCode(body(p, b, dev));
        ok++;
      } catch (e) {
        if (!fail++) toastErr(`${b.name}: ${e.message}`);
      }
      setProgress(((ok + fail) / p.buttons.length) * 100);
    }
    setProgress(null);
    onSaved(ok ? dev : null);
    if (!fail) {
      toastOk(`${dev} added · ${ok} buttons`);
      onClose();
    } else toastErr(`${ok} buttons added, ${fail} failed`);
  };

  if (!all.length) return <p class="muted">No presets available.</p>;

  const crumbs = (
    <nav aria-label="Breadcrumb" class="crumbs">
      From presets
      {cat && <><Icon n="chev-r" s={14} w={2} />{brand ? cat : <b>{cat}</b>}</>}
      {brand && <><Icon n="chev-r" s={14} w={2} /><b>{brand}</b></>}
    </nav>
  );

  if (!cat) {
    return (
      <div class="group">
        {cats.map((c) => (
          <Row key={c} icon={deviceIcon(c)} title={c} sub={`${uniq(all.filter((p) => p.category === c).map((p) => p.brand)).length} brands`} chev onClick={() => setCat(c)} />
        ))}
      </div>
    );
  }
  if (!brand) {
    return (
      <>
        {crumbs}
        <div class="group">
          {brands.map((b) => {
            const n = all.filter((p) => p.category === cat && p.brand === b).length;
            return <Row key={b} title={b} sub={`${n} model${n === 1 ? '' : 's'}`} chev onClick={() => setBrand(b)} />;
          })}
        </div>
        <button class="link-btn accent" style={{ alignSelf: 'center' }} onClick={other}>Not listed? Try another method</button>
      </>
    );
  }
  return (
    <>
      {crumbs}
      <Banner kind="info">Point the box at the {cat.toLowerCase()}, then tap <b style={{ display: 'inline' }}>Test power</b> on each model until one works.</Banner>
      <div class="stack" style={{ gap: '10px' }}>
        {models.map((p) => (
          <div key={p.i} class={'card tight preset-card' + (tested === p.i ? ' sel' : '')}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div class="rt">
                <b>{p.model}</b>
                <small class="num">{p.protocol} · {p.buttons.length} buttons</small>
                <span style={{ marginTop: '6px' }}><Badge confidence={p.confidence} /></span>
              </div>
              <button class="btn btn-sm" onClick={() => test(p)}><Icon n="power" s={18} />Test power</button>
            </div>
            {tested === p.i && (
              <div class="confirm">
                <p style={{ fontSize: '14px', fontWeight: 600, display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <Icon n="check" s={18} w={2.2} />Power sent. Did the {cat.toLowerCase()} react?
                </p>
                <Field label="Save as"><Input value={devName} onInput={setDevName} maxLength={23} /></Field>
                {progress !== null && <Progress pct={progress} label="Saving buttons" />}
                <div class="two">
                  <button class="btn btn-sm" disabled={progress !== null} onClick={() => test(p)}>Try again</button>
                  <button class="btn btn-primary btn-sm" disabled={progress !== null || !devName.trim()} onClick={() => saveAll(p)}>Yes, save it</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <button class="link-btn accent" style={{ alignSelf: 'center' }} onClick={other}>Not listed? Try another method</button>
    </>
  );
}
