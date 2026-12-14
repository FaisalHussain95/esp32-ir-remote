import { useEffect, useMemo, useState } from 'preact/hooks';
import { get, post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Icon } from './icons.jsx';
import { Sheet, Field, Input, Select, Dialog } from './ui.jsx';
import { halfStepKey } from './AcCard.jsx';

// Add / edit AC sheet: name, brand search (presets ac_brands), optional model, advanced protocol.
export function AcEditor({ ac, idx, protocols, brands, onClose, onSaved, onFind }) {
  const [name, setName] = useState(ac ? ac.name : '');
  const [q, setQ] = useState('');
  const [proto, setProto] = useState(ac ? ac.protocol_name : '');
  const [brand, setBrand] = useState(() => {
    const b = ac && brands.find((x) => x.protocol === ac.protocol_name);
    return b ? b.brand : '';
  });
  const [model, setModel] = useState(ac && ac.model >= 0 ? String(ac.model) : '');
  const [models, setModels] = useState([]);
  const [adv, setAdv] = useState(!!ac && !brands.some((x) => x.protocol === ac.protocol_name));
  const [half, setHalf] = useState(localStorage.getItem(halfStepKey(idx)) === '1');
  const [busy, setBusy] = useState(false);
  const [confirmRm, setConfirmRm] = useState(false);

  const acProtos = useMemo(() => protocols.filter((p) => p.ac).map((p) => p.name).sort(), [protocols]);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? brands.filter((b) => b.brand.toLowerCase().includes(s) || b.protocol.toLowerCase().includes(s)) : brands;
    return list.slice(0, s ? 12 : 6);
  }, [q, brands]);

  useEffect(() => {
    if (!proto) return setModels([]);
    let live = true;
    get('/api/ac/models?protocol=' + encodeURIComponent(proto))
      .then((m) => live && setModels(Array.isArray(m) ? m : []))
      .catch(() => live && setModels([]));
    return () => {
      live = false;
    };
  }, [proto]);

  // A brand preset may name a model: select it once the model list is known.
  useEffect(() => {
    const b = brands.find((x) => x.brand === brand);
    if (b && b.model) {
      const m = models.find((x) => x.name === b.model);
      setModel(m ? String(m.id) : b.model);
    }
  }, [models, brand]);

  const pickBrand = (b) => {
    setBrand(b.brand);
    setProto(b.protocol);
    setModel('');
  };

  const save = async () => {
    setBusy(true);
    try {
      const m = model === '' ? null : /^-?\d+$/.test(model) ? Number(model) : model;
      const r = await post('/api/ac/config', { idx, name: name.trim(), protocol: proto, model: m });
      localStorage.setItem(halfStepKey(r.idx), half ? '1' : '0');
      toastOk(idx < 0 ? 'AC added' : 'Saved');
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
      setBusy(false);
    }
  };

  const remove = async () => {
    try {
      await post('/api/ac/remove', { idx });
      toastOk('AC removed');
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };

  return (
    <>
    <Sheet title={idx < 0 ? 'Add an AC' : `Edit ${ac ? ac.name : 'AC'}`} onClose={onClose}>
      <Field label="Name">
        <Input value={name} onInput={setName} maxLength={23} placeholder="Living room" autocomplete="off" />
      </Field>

      {brands.length > 0 && (
        <div class="field">
          <span class="fl">Brand</span>
          <Input icon="search" value={q} onInput={setQ} placeholder="Search brands" aria-label="Search brands"
            after={<span class="faint" style={{ fontSize: '13px' }}>{brands.length} brands</span>} />
          <div class="group" role="listbox" aria-label="Matching brands">
            {matches.map((b) => (
              <button key={b.brand} role="option" aria-selected={b.brand === brand} class={'row' + (b.brand === brand ? ' sel' : '')} onClick={() => pickBrand(b)}>
                <span class="rt"><b>{b.brand}</b><small>{b.protocol}{b.model ? ` · ${b.model}` : ''}</small></span>
                {b.brand === brand && <Icon n="check" s={20} w={2.2} cls="chev" />}
              </button>
            ))}
            {matches.length === 0 && <div class="row"><span class="rt"><small>No brand matches “{q}”. Try Find it for me, or pick the protocol below.</small></span></div>}
          </div>
        </div>
      )}

      {models.length > 0 && (
        <Field label={<>Model <span class="faint" style={{ fontWeight: 500 }}>(optional)</span></>}>
          <Select value={model} onChange={setModel}
            options={[['', 'Default'], ...models.map((m) => [String(m.id), m.name]), ...(model && !/^-?\d+$/.test(model) ? [[model, model]] : [])]} />
        </Field>
      )}

      <button class="pick" aria-expanded={adv} onClick={() => setAdv(!adv)}>
        <Icon n="code" s={20} />
        <span class="kv">
          {proto && <span class="k">Protocol</span>}
          <span class="v" style={{ fontSize: '14px' }}>{proto && !adv ? proto : 'Advanced: pick protocol manually'}</span>
        </span>
        <Icon n={adv ? 'chev-u' : 'chev-d'} s={20} />
      </button>
      {adv && (
        <Select value={proto} aria-label="Protocol" onChange={(p) => { setProto(p); setBrand(''); setModel(''); }}
          options={[['', 'Choose a protocol…'], ...(acProtos.includes(proto) || !proto ? acProtos : [proto, ...acProtos]).map((p) => [p, p])]} />
      )}

      <label class="check">
        <input type="checkbox" checked={half} onChange={(e) => setHalf(e.currentTarget.checked)} /> Half-degree steps (0.5°)
      </label>

      <div class="two">
        <button class="btn" onClick={() => onFind(name.trim())}><Icon n="target" s={20} />Find it for me</button>
        <button class="btn btn-primary" disabled={busy || !name.trim() || !proto} onClick={save}>Save</button>
      </div>
      {idx >= 0 && (
        <button class="link-btn danger" style={{ alignSelf: 'center' }} onClick={() => setConfirmRm(true)}><Icon n="trash" s={18} />Remove this AC</button>
      )}

    </Sheet>
      {confirmRm && (
        <Dialog label="Remove AC" onClose={() => setConfirmRm(false)}>
          <h2>Remove {ac.name}?</h2>
          <p class="muted" style={{ marginBottom: '16px' }}>Its schedules will stop working. You can add it again any time.</p>
          <div class="two">
            <button class="btn" onClick={() => setConfirmRm(false)}>Cancel</button>
            <button class="btn btn-danger solid" onClick={remove}>Remove</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
