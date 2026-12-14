import { useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { SubPage, Seg, Chip, Pick } from './ui.jsx';
import { MODES, FANS } from './AcCard.jsx';
import { groupDevices } from '../devices.js';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const PRESETS = [[0x7f, 'Every day'], [0x3e, 'Weekdays'], [0x41, 'Weekends']];
const pad = (n) => String(n).padStart(2, '0');

export function daysLabel(d) {
  const p = PRESETS.find(([m]) => m === d);
  if (p) return p[1];
  if (!d) return 'Never';
  return DAY_NAMES.filter((_, i) => d & (1 << i)).map((n) => n.slice(0, 3)).join(', ');
}

const TZ_NAMES = { 'PKT-5': 'Pakistan time (PKT)', 'UTC0': 'UTC', 'CET-1CEST,M3.5.0,M10.5.0/3': 'Central European time', 'IST-5:30': 'India time (IST)' };

export function ScheduleEditor({ item, state, codes, onClose, onSave, onDelete }) {
  const acs = state.acs || [];
  const [s, setS] = useState(
    item || { enabled: true, hour: 22, minute: 0, days: 0x7f, action: 0, ac_idx: acs.length ? acs[0].idx : 0, mode: 'cool', temp: 24, fan: 'auto', code_id: -1 }
  );
  const [busy, setBusy] = useState(false);
  const upd = (patch) => setS({ ...s, ...patch });
  const mode = s.mode === 'fan_only' ? 'fan' : s.mode;
  const codeOk = s.action !== 2 || codes.some((c) => c.id === s.code_id);
  const save = async () => {
    setBusy(true);
    await onSave({ ...s, temp: Number(s.temp), ac_idx: Number(s.ac_idx), code_id: Number(s.code_id) });
    setBusy(false);
  };

  return (
    <SubPage title={item ? 'Edit schedule' : 'New schedule'} onBack={onClose}>
      <div class="stack" style={{ gap: '20px' }}>
        <div class="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', padding: '20px' }}>
          <label class="faint" for="sched-time" style={{ fontSize: '13px', fontWeight: 600 }}>Time</label>
          <input id="sched-time" class="time-in num" type="time" value={`${pad(s.hour)}:${pad(s.minute)}`}
            onChange={(e) => {
              const [h, m] = e.currentTarget.value.split(':').map(Number);
              if (!isNaN(h)) upd({ hour: h, minute: m || 0 });
            }} />
          <span class="faint" style={{ fontSize: '13px' }}>{TZ_NAMES[state.device.tz] || `Time zone ${state.device.tz}`}</span>
        </div>

        <div>
          <div class="lbl"><span>Repeat</span><span class="faint">{daysLabel(s.days)}</span></div>
          <div class="days" role="group" aria-label="Days">
            {DAY_NAMES.map((n, b) => (
              <button key={b} class={'day' + (s.days & (1 << b) ? ' on' : '')} aria-label={n} aria-pressed={!!(s.days & (1 << b))} onClick={() => upd({ days: s.days ^ (1 << b) })}>{n[0]}</button>
            ))}
          </div>
          <div class="chips" style={{ marginTop: '10px' }}>
            {PRESETS.map(([m, l]) => <Chip key={m} on={s.days === m} label={l} onClick={() => upd({ days: m })} />)}
          </div>
        </div>

        <div>
          <div class="lbl"><span>Action</span></div>
          <Seg label="Action" value={String(s.action)} options={[['0', 'AC off'], ['1', 'AC on'], ['2', 'Remote button']]} onChange={(v) => upd({ action: Number(v) })} />
        </div>

        {s.action !== 2 && (
          <Pick icon="ac" k="Which AC" value={s.ac_idx} options={acs.map((a) => [a.idx, a.name])} onChange={(v) => upd({ ac_idx: Number(v) })} />
        )}

        {s.action === 1 && (
          <div class={`card tight ac m-${mode}`} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div class="lbl" style={{ margin: 0 }}><span>Turn on with</span></div>
            <Seg label="Mode" value={s.mode} options={MODES} onChange={(m) => upd({ mode: m })} />
            <div class="temp-row">
              <span class="muted" style={{ flex: 1, fontWeight: 600, fontSize: '14px' }}>Temperature</span>
              <button class="iconbtn filled" aria-label="Lower" onClick={() => upd({ temp: Math.max(16, s.temp - 1) })}><Icon n="minus" /></button>
              <span class="num" style={{ fontSize: '24px', fontWeight: 600, width: '64px', textAlign: 'center' }} aria-live="polite">{s.temp}°</span>
              <button class="iconbtn filled" aria-label="Raise" onClick={() => upd({ temp: Math.min(32, s.temp + 1) })}><Icon n="plus" /></button>
            </div>
            <Pick icon="fan" k="Fan speed" value={s.fan} options={FANS} onChange={(fan) => upd({ fan })} />
          </div>
        )}

        {s.action === 2 && (
          <div class="pick">
            <Icon n="remote" s={20} />
            <span class="kv">
              <span class="k">Button to press</span>
              <span class="v">{(codes.find((c) => c.id === s.code_id) || {}).name ? `${codes.find((c) => c.id === s.code_id).device} · ${codes.find((c) => c.id === s.code_id).name}` : 'Choose a button…'}</span>
            </span>
            <Icon n="chev-d" s={20} />
            <select aria-label="Button to press" value={String(s.code_id)} onChange={(e) => upd({ code_id: Number(e.currentTarget.value) })}>
              <option value="-1">Choose a button…</option>
              {groupDevices(codes).map(([d, list]) => (
                <optgroup key={d} label={d}>
                  {list.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        )}

        <button class="btn btn-primary btn-lg btn-block" disabled={busy || !s.days || !codeOk} onClick={save}>Save schedule</button>
        {item && <button class="btn btn-danger btn-block" disabled={busy} onClick={onDelete}><Icon n="trash" s={20} />Delete</button>}
      </div>
    </SubPage>
  );
}
