import { useEffect, useState } from 'preact/hooks';
import { get, post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Icon } from './icons.jsx';
import { Banner, Switch, Hero } from './ui.jsx';
import { ScheduleEditor, daysLabel } from './ScheduleEditor.jsx';
import { MODE_ICON, MODES, FAN_NAME } from './AcCard.jsx';
import { deviceIcon } from '../devices.js';

const pad = (n) => String(n).padStart(2, '0');

// "tonight" / "tomorrow" / weekday of the next run, using the phone's clock.
function nextRun(s) {
  if (!s.enabled || !s.days) return '';
  const now = new Date();
  for (let d = 0; d < 8; d++) {
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, s.hour, s.minute);
    if (t <= now || !(s.days & (1 << t.getDay()))) continue;
    if (d === 0) return s.hour >= 17 ? 'tonight' : 'today';
    if (d === 1) return 'tomorrow';
    return t.toLocaleDateString(undefined, { weekday: 'long' });
  }
  return '';
}

export function Schedules({ state, codes }) {
  const [items, setItems] = useState(null);
  const [edit, setEdit] = useState(null); // null | index | -1 new
  const acs = state.acs || [];

  useEffect(() => {
    get('/api/schedules').then((s) => setItems(Array.isArray(s) ? s : [])).catch((e) => { toastErr(e); setItems([]); });
  }, []);

  // The firmware stores the whole list at once.
  const store = async (list, msg) => {
    try {
      await post('/api/schedules', list);
      setItems(list);
      if (msg) toastOk(msg);
      return true;
    } catch (e) {
      toastErr(e, { label: 'Retry', fn: () => store(list, msg) });
      return false;
    }
  };

  const describe = (s) => {
    const ac = acs.find((a) => a.idx === s.ac_idx);
    if (s.action === 2) {
      const c = codes.find((x) => x.id === s.code_id);
      return [c ? deviceIcon(c.device) : 'remote', c ? c.device : 'Missing button', c ? c.name : '?'];
    }
    const acName = ac ? `${ac.name} AC` : `AC ${s.ac_idx + 1}`;
    if (s.action === 0) return ['ac', acName, 'Off'];
    const m = (MODES.find(([k]) => k === s.mode) || ['', s.mode])[1];
    const f = FAN_NAME[s.fan] || s.fan;
    return [MODE_ICON[s.mode] || 'snow', acName, `On · ${m} ${s.temp}° · ${f[0].toUpperCase() + f.slice(1)} fan`];
  };

  const synced = !!state.device.time;
  return (
    <main class="screen">
      <div class="page-h">
        <h1>Schedules</h1>
        <span class="sp" />
        {items && items.length < 16 && <button class="iconbtn filled" aria-label="New schedule" onClick={() => setEdit(-1)}><Icon n="plus" /></button>}
      </div>
      {!synced && (
        <div style={{ marginBottom: '16px' }}>
          <Banner title="Clock not synced yet">Schedules will run once the box gets the time from the internet. Check Wi-Fi in Settings.</Banner>
        </div>
      )}
      {!items ? (
        <div class="stack" style={{ gap: '10px' }}><div class="sk" style={{ height: '96px' }} /><div class="sk" style={{ height: '96px' }} /></div>
      ) : items.length === 0 ? (
        <div class="card empty">
          <Hero icon="clock" card={false} />
          <h2>No schedules yet</h2>
          <p class="muted">Turn the AC off at night or on before you get home, every day or just on weekdays.</p>
          <button class="btn btn-primary btn-lg btn-block" onClick={() => setEdit(-1)}><Icon n="plus" s={20} />New schedule</button>
        </div>
      ) : (
        <div class="stack" style={{ gap: '10px' }}>
          {items.map((s, i) => {
            const [icon, who, what] = describe(s);
            const when = `${pad(s.hour)}:${pad(s.minute)}`;
            const next = synced && nextRun(s);
            return (
              <div key={i} class={'rule' + (s.enabled ? '' : ' disabled')} role="button" tabIndex={0} aria-label={`Edit schedule ${when} ${daysLabel(s.days)}`}
                onClick={() => setEdit(i)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setEdit(i))}>
                <div class="when"><span class="time num">{when}</span><span class="days">{daysLabel(s.days)}</span></div>
                <Switch on={s.enabled} label={`Enable ${when} ${daysLabel(s.days)}`}
                  onChange={(v) => store(items.map((x, j) => (j === i ? { ...x, enabled: v } : x)), v ? `${when} on` : `${when} paused`)} />
                <div class="act"><Icon n={icon} s={18} /><span>{who} → <b style={{ color: 'var(--text)' }}>{what}</b></span></div>
                {next && <div class="act faint" style={{ fontSize: '13px' }}>Next: {next}</div>}
              </div>
            );
          })}
        </div>
      )}
      {edit !== null && (
        <ScheduleEditor
          item={edit >= 0 ? items[edit] : null}
          state={state}
          codes={codes}
          onClose={() => setEdit(null)}
          onSave={async (s) => (await store(edit >= 0 ? items.map((x, j) => (j === edit ? s : x)) : [...items, s], 'Schedule saved')) && setEdit(null)}
          onDelete={async () => (await store(items.filter((_, j) => j !== edit), 'Schedule deleted')) && setEdit(null)}
        />
      )}
    </main>
  );
}
