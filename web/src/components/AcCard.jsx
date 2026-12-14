import { useRef } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { Seg, Chip, Select, fmtDuration } from './ui.jsx';

const MODES = [['auto', 'Auto'], ['cool', 'Cool'], ['heat', 'Heat'], ['dry', 'Dry'], ['fan_only', 'Fan']];
const FANS = [['auto', 'Auto'], ['min', 'Min'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['max', 'Max']];
const SWV = [['off', 'Off'], ['auto', 'Swing'], ['highest', 'Highest'], ['high', 'High'], ['upper_middle', 'Upper mid'], ['middle', 'Middle'], ['low', 'Low'], ['lowest', 'Lowest']];
const SWH = [['off', 'Off'], ['auto', 'Swing'], ['left_max', 'Far left'], ['left', 'Left'], ['middle', 'Middle'], ['right', 'Right'], ['right_max', 'Far right'], ['wide', 'Wide']];
const FLAGS = [['turbo', 'Turbo'], ['quiet', 'Quiet'], ['econo', 'Eco'], ['light', 'Light'], ['filter', 'Filter'], ['clean', 'Clean'], ['beep', 'Beep']];
const TIMERS = [['0', 'Off timer: none'], ['30', 'Off in 30 min'], ['60', 'Off in 1 h'], ['120', 'Off in 2 h'], ['180', 'Off in 3 h'], ['240', 'Off in 4 h'], ['360', 'Off in 6 h'], ['480', 'Off in 8 h']];

export const halfStepKey = (idx) => `ac_half_${idx}`;

export function AcCard({ ac, acSend, acLocal, refresh, onEdit }) {
  const st = ac.state;
  const tTimer = useRef(null);
  const half = localStorage.getItem(halfStepKey(ac.idx)) === '1' || st.temp % 1 !== 0;
  const step = half ? 0.5 : 1;
  const [lo, hi] = st.celsius === false ? [60, 86] : [16, 31];
  const set = (patch) => acSend(ac.idx, patch);

  const bump = (d) => {
    const t = Math.min(hi, Math.max(lo, Math.round((st.temp + d * step) / step) * step));
    acLocal(ac.idx, { temp: t });
    clearTimeout(tTimer.current);
    tTimer.current = setTimeout(() => acSend(ac.idx, { temp: t }), 450);
  };

  const setTimer = async (m) => {
    try {
      await post('/api/ac/timer', { idx: ac.idx, minutes: Number(m) });
      toastOk(Number(m) ? `${ac.name} turns off in ${fmtDuration(m * 60)}` : 'Off timer cancelled');
      refresh().catch(() => {});
    } catch (e) {
      toastErr(e);
    }
  };

  return (
    <div class={'card ac' + (st.power ? ' running' : '')}>
      <div class="card-head">
        <div>
          <h3>{ac.name}</h3>
          <small class="muted">{ac.protocol_name}{ac.model_name ? ` · ${ac.model_name}` : ''}{ac.off_timer_s > 0 ? ` · off in ${fmtDuration(ac.off_timer_s)}` : ''}</small>
        </div>
        <button class="icon" onClick={onEdit} aria-label="Edit unit">✎</button>
      </div>

      <div class="ac-main">
        <button class={'power' + (st.power ? ' on' : '')} onClick={() => set({ power: !st.power })} aria-label="Power">
          ⏻<span>{st.power ? 'ON' : 'OFF'}</span>
        </button>
        <div class="temp">
          <button class="round" onClick={() => bump(-1)} aria-label="Colder">−</button>
          <div class="tval">
            {half ? st.temp.toFixed(1) : Math.round(st.temp)}
            <sup>°{st.celsius === false ? 'F' : 'C'}</sup>
          </div>
          <button class="round" onClick={() => bump(1)} aria-label="Warmer">+</button>
        </div>
      </div>

      <div class="lbl">Mode</div>
      <Seg value={st.mode} options={MODES} onChange={(mode) => set({ mode })} />
      <div class="lbl">Fan</div>
      <Seg value={st.fan === 'medium_high' ? 'medium' : st.fan} options={FANS} onChange={(fan) => set({ fan })} small />

      <div class="row2">
        <label class="field">
          <span>Vertical swing</span>
          <Select value={st.swingv} options={SWV} onChange={(swingv) => set({ swingv })} />
        </label>
        <label class="field">
          <span>Horizontal swing</span>
          <Select value={st.swingh} options={SWH} onChange={(swingh) => set({ swingh })} />
        </label>
      </div>

      <div class="chips">
        {FLAGS.map(([k, label]) => (
          <Chip key={k} on={st[k]} label={label} onClick={() => set({ [k]: !st[k] })} />
        ))}
        <Chip on={st.sleep >= 0} label="Sleep" onClick={() => set({ sleep: st.sleep >= 0 ? -1 : 0 })} />
      </div>

      <div class="row2">
        <Select value="" options={[['', ac.off_timer_s > 0 ? `Off in ${fmtDuration(ac.off_timer_s)}` : 'Off timer…'], ...TIMERS]} onChange={(v) => v !== '' && setTimer(v)} />
        <button onClick={() => acSend(ac.idx, { resend: true })}>↻ Resend</button>
      </div>
    </div>
  );
}
