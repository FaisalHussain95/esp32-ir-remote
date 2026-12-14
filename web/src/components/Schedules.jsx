import { useEffect, useState } from 'preact/hooks';
import { get, post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Select, Chip } from './ui.jsx';

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']; // bit 0 = Sunday
const MODES = [['cool', 'Cool'], ['heat', 'Heat'], ['dry', 'Dry'], ['fan_only', 'Fan'], ['auto', 'Auto']];
const FANS = [['auto', 'Fan auto'], ['low', 'Fan low'], ['medium', 'Fan medium'], ['high', 'Fan high'], ['max', 'Fan max']];
const pad = (n) => String(n).padStart(2, '0');

export function Schedules({ state, codes }) {
  const [items, setItems] = useState(null);
  const [dirty, setDirty] = useState(false);
  const acs = state.acs || [];

  useEffect(() => {
    get('/api/schedules').then((s) => setItems(Array.isArray(s) ? s : [])).catch((e) => { toastErr(e); setItems([]); });
  }, []);

  const upd = (i, patch) => {
    setItems(items.map((s, j) => (j === i ? { ...s, ...patch } : s)));
    setDirty(true);
  };
  const add = () => {
    setItems([...items, { enabled: true, hour: 22, minute: 0, days: 0x7f, action: 0, ac_idx: acs.length ? acs[0].idx : 0, mode: 'cool', temp: 24, fan: 'auto', code_id: -1 }]);
    setDirty(true);
  };
  const del = (i) => {
    setItems(items.filter((_, j) => j !== i));
    setDirty(true);
  };
  const save = async () => {
    for (const s of items) if (s.action === 2 && !codes.some((c) => c.id === Number(s.code_id))) return toastErr('Choose a button for every "Send code" schedule');
    try {
      await post('/api/schedules', items.map((s) => ({ ...s, temp: Number(s.temp), ac_idx: Number(s.ac_idx), code_id: Number(s.code_id) })));
      toastOk('Schedules saved');
      setDirty(false);
    } catch (e) {
      toastErr(e);
    }
  };

  if (!items) return <p class="muted center">Loading…</p>;

  const byDevice = {};
  codes.forEach((c) => (byDevice[c.device] = byDevice[c.device] || []).push(c));

  return (
    <section>
      <p class="muted small center">
        Device time: {state.device.time || 'not synced yet (needs internet)'} · {state.device.tz}
      </p>
      {items.length === 0 && <p class="muted center">No schedules.</p>}
      {items.map((s, i) => (
        <div key={i} class={'card sched' + (s.enabled ? '' : ' disabled')}>
          <div class="row">
            <input type="time" value={`${pad(s.hour)}:${pad(s.minute)}`} onChange={(e) => {
              const [h, m] = e.currentTarget.value.split(':').map(Number);
              if (!isNaN(h)) upd(i, { hour: h, minute: m || 0 });
            }} />
            <span class="grow" />
            <label class="switch">
              <input type="checkbox" checked={s.enabled} onChange={(e) => upd(i, { enabled: e.currentTarget.checked })} />
              <span />
            </label>
            <button class="icon danger" onClick={() => del(i)} aria-label="Delete schedule">🗑</button>
          </div>
          <div class="days">
            {DAYS.map((d, b) => (
              <Chip key={b} on={s.days & (1 << b)} label={d} onClick={() => upd(i, { days: s.days ^ (1 << b) })} />
            ))}
          </div>
          <Select value={String(s.action)} options={[['0', 'Turn AC off'], ['1', 'Turn AC on'], ['2', 'Send a button']]} onChange={(v) => upd(i, { action: Number(v) })} />
          {s.action !== 2 && (
            <Select value={String(s.ac_idx)} options={acs.map((a) => [String(a.idx), a.name])} onChange={(v) => upd(i, { ac_idx: Number(v) })} />
          )}
          {s.action === 1 && (
            <div class="row3">
              <Select value={s.mode} options={MODES} onChange={(mode) => upd(i, { mode })} />
              <input type="number" min="16" max="32" value={s.temp} onInput={(e) => upd(i, { temp: e.currentTarget.value })} aria-label="Temperature" />
              <Select value={s.fan} options={FANS} onChange={(fan) => upd(i, { fan })} />
            </div>
          )}
          {s.action === 2 && (
            <select value={String(s.code_id)} onChange={(e) => upd(i, { code_id: Number(e.currentTarget.value) })}>
              <option value="-1">Choose a button…</option>
              {Object.entries(byDevice).map(([d, list]) => (
                <optgroup key={d} label={d}>
                  {list.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
          )}
        </div>
      ))}
      <div class="toolbar">
        {items.length < 16 && <button onClick={add}>+ Add schedule</button>}
        <span class="grow" />
        <button class="primary" disabled={!dirty} onClick={save}>Save</button>
      </div>
    </section>
  );
}
