import { useEffect, useMemo, useState } from 'preact/hooks';
import { get, post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Modal, Field, Select, Text, Tabs } from './ui.jsx';
import { FindMyAcWizard } from './FindMyAcWizard.jsx';
import { halfStepKey } from './AcCard.jsx';

export function AcEditor({ ac, idx, protocols, brands, onClose, onSaved }) {
  const [name, setName] = useState(ac ? ac.name : 'Air conditioner');
  const [how, setHow] = useState(ac ? 'protocol' : 'brand');
  const [brand, setBrand] = useState('');
  const [proto, setProto] = useState(ac ? ac.protocol_name : 'TCL112AC');
  const [model, setModel] = useState(ac && ac.model >= 0 ? String(ac.model) : '');
  const [models, setModels] = useState([]);
  const [half, setHalf] = useState(localStorage.getItem(halfStepKey(idx)) === '1');
  const [wizard, setWizard] = useState(false);
  const [busy, setBusy] = useState(false);

  const acProtos = useMemo(() => protocols.filter((p) => p.ac).map((p) => p.name).sort(), [protocols]);

  useEffect(() => {
    if (!proto) return;
    let live = true;
    get('/api/ac/models?protocol=' + encodeURIComponent(proto))
      .then((m) => live && setModels(Array.isArray(m) ? m : []))
      .catch(() => live && setModels([]));
    return () => (live = false);
  }, [proto]);

  // A brand preset may name a model: select it once the model list is known.
  useEffect(() => {
    const b = brands.find((x) => x.brand === brand);
    if (b && b.model) {
      const m = models.find((x) => x.name === b.model);
      setModel(m ? String(m.id) : b.model);
    }
  }, [models, brand]);

  const pickBrand = (v) => {
    setBrand(v);
    const b = brands.find((x) => x.brand === v);
    if (b) {
      setProto(b.protocol);
      setModel('');
    }
  };

  const save = async (protoName = proto, mdl = model) => {
    setBusy(true);
    try {
      const m = mdl === '' ? null : /^-?\d+$/.test(mdl) ? Number(mdl) : mdl;
      const r = await post('/api/ac/config', { idx, name: name.trim(), protocol: protoName, model: m });
      localStorage.setItem(halfStepKey(r.idx), half ? '1' : '0');
      toastOk('Saved');
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
    }
    setBusy(false);
  };

  const remove = async () => {
    if (!confirm(`Remove ${ac.name}?`)) return;
    try {
      await post('/api/ac/remove', { idx });
      onSaved();
      onClose();
    } catch (e) {
      toastErr(e);
    }
  };

  if (wizard) {
    return (
      <Modal title="Find my AC" onClose={() => setWizard(false)}>
        <FindMyAcWizard
          protocols={acProtos}
          brands={brands}
          onCancel={() => setWizard(false)}
          onFound={(p) => {
            setProto(p);
            setModel('');
            setHow('protocol');
            setWizard(false);
            if (idx >= 0) save(p, '');
            else toastOk(`${p} selected, press Save`);
          }}
        />
      </Modal>
    );
  }

  const brandOpts = [['', 'Choose a brand…'], ...brands.map((b) => [b.brand, b.brand])];
  const sel = brands.find((b) => b.brand === brand);

  return (
    <Modal title={idx < 0 ? 'Add air conditioner' : 'Edit air conditioner'} onClose={onClose}>
      <Field label="Name">
        <Text value={name} onInput={setName} maxLength={23} />
      </Field>
      <Tabs tabs={[['brand', 'By brand'], ['protocol', 'By protocol']]} value={how} onChange={setHow} />
      {how === 'brand' ? (
        <Field label="Brand" hint={sel ? `${sel.protocol}${sel.note ? ' · ' + sel.note : ''}` : ''}>
          <Select value={brand} options={brandOpts} onChange={pickBrand} />
        </Field>
      ) : (
        <Field label="Protocol">
          <Select value={proto} options={(acProtos.includes(proto) ? acProtos : [proto, ...acProtos]).map((p) => [p, p])} onChange={(p) => { setProto(p); setModel(''); }} />
        </Field>
      )}
      <Field label="Model" hint={models.length ? '' : 'This protocol has no model variants'}>
        <Select
          value={model}
          options={[['', 'Default'], ...models.map((m) => [String(m.id), m.name]), ...(model && !/^-?\d+$/.test(model) ? [[model, model]] : [])]}
          onChange={setModel}
          disabled={!models.length && !model}
        />
      </Field>
      <label class="check">
        <input type="checkbox" checked={half} onChange={(e) => setHalf(e.currentTarget.checked)} /> 0.5° temperature steps
      </label>
      <p class="muted">Current protocol: <b>{proto}</b>. Not sure? The wizard tries every AC protocol for you.</p>
      <button class="wide" onClick={() => setWizard(true)}>🔍 Find my AC</button>
      <div class="actions">
        {idx >= 0 && <button class="danger" onClick={remove}>Remove</button>}
        <span class="grow" />
        <button onClick={onClose}>Cancel</button>
        <button class="primary" disabled={busy || !name.trim() || !proto} onClick={() => save(proto, model)}>Save</button>
      </div>
    </Modal>
  );
}
