import { useEffect, useRef, useState } from 'preact/hooks';
import { post } from '../api.js';
import { useHold } from '../hooks.js';
import { toastErr, sent } from '../toast.js';
import { Icon } from './icons.jsx';
import { Seg, Chip, Pick, Sheet, fmtClock } from './ui.jsx';

export const MODES = [['auto', 'Auto', 'auto'], ['cool', 'Cool', 'snow'], ['heat', 'Heat', 'sun'], ['dry', 'Dry', 'drop'], ['fan_only', 'Fan', 'fan']];
export const MODE_CAP = { auto: 'Auto', cool: 'Cooling', heat: 'Heating', dry: 'Drying', fan_only: 'Fan only' };
export const MODE_ICON = { auto: 'auto', cool: 'snow', heat: 'sun', dry: 'drop', fan_only: 'fan' };
export const FANS = [['auto', 'Auto'], ['min', 'Min'], ['low', 'Low'], ['medium', 'Med'], ['high', 'High'], ['max', 'Max']];
export const FAN_NAME = { auto: 'auto', min: 'min', low: 'low', medium: 'medium', high: 'high', max: 'max', medium_high: 'medium-high' };
const SWV = [['off', 'Off'], ['auto', 'Auto'], ['highest', 'Highest'], ['high', 'High'], ['upper_middle', 'Upper middle'], ['middle', 'Middle'], ['low', 'Low'], ['lowest', 'Lowest']];
const SWH = [['off', 'Off'], ['auto', 'Auto'], ['left_max', 'Far left'], ['left', 'Left'], ['middle', 'Middle'], ['right', 'Right'], ['right_max', 'Far right'], ['wide', 'Wide']];
const EXTRAS = [['turbo', 'Turbo', 'bolt'], ['quiet', 'Quiet', 'vol-low'], ['econo', 'Eco', 'leaf'], ['light', 'Light', 'bulb'], ['filter', 'Filter', 'filter'], ['clean', 'Clean', 'sparkle'], ['beep', 'Beep', 'bell']];
const TIMER_SEG = [['0', 'Off'], ['30', '30 min'], ['60', '1 h'], ['120', '2 h'], ['custom', 'Custom']];
const TIMER_MORE = [[15, '15 min'], [45, '45 min'], [90, '1.5 h'], [180, '3 h'], [240, '4 h'], [360, '6 h'], [480, '8 h'], [720, '12 h']];

export const halfStepKey = (idx) => `ac_half_${idx}`;
export const brandOf = (brands, proto) => {
  const b = (brands || []).find((x) => x.protocol === proto);
  return b ? b.brand.replace(/\s*\(.*\)$/, '') : '';
};

// Remaining off-timer seconds, ticking locally between polls.
function useCountdown(s) {
  const [now, setNow] = useState(Date.now());
  const base = useRef({ s, at: Date.now() });
  if (base.current.s !== s) base.current = { s, at: Date.now() };
  useEffect(() => {
    if (!s) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [s > 0]);
  return Math.max(0, base.current.s - Math.floor((now - base.current.at) / 1000));
}

export function AcCard({ ac, brands, acSend, acLocal, refresh, onEdit }) {
  const st = ac.state;
  const on = st.power;
  const [pulse, setPulse] = useState(false);
  const [custom, setCustom] = useState(false);
  const half = localStorage.getItem(halfStepKey(ac.idx)) === '1' || st.temp % 1 !== 0;
  const step = half ? 0.5 : 1;
  const [lo, hi] = st.celsius === false ? [60, 86] : [16, 31];
  const deg = st.celsius === false ? '°F' : '°C';

  // Temperature: optimistic on every step, one IR burst 300 ms after the last change.
  const temp = useRef(st.temp);
  const debounce = useRef(null);
  if (!debounce.current) temp.current = st.temp;
  const bump = (d) => {
    const t = Math.min(hi, Math.max(lo, Math.round((temp.current + d * step) / step) * step));
    temp.current = t;
    acLocal(ac.idx, { temp: t });
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => {
      debounce.current = null;
      acSend(ac.idx, { temp: t }, `${t}°`);
    }, 300);
  };
  const down = useHold(() => bump(-1));
  const up = useHold(() => bump(1));

  const set = (patch, what) => acSend(ac.idx, patch, what);
  const power = async () => {
    if (await acSend(ac.idx, { power: !on }, on ? 'AC off' : 'AC on')) {
      setPulse(true);
      setTimeout(() => setPulse(false), 420);
    }
  };

  const remaining = useCountdown(ac.off_timer_s || 0);
  const setTimer = async (m) => {
    m = Number(m);
    setCustom(false);
    try {
      await post('/api/ac/timer', { idx: ac.idx, minutes: m });
      sent(m ? `turns off in ${m >= 60 ? m / 60 + ' h' : m + ' min'}` : 'timer cancelled');
      refresh().catch(() => {});
    } catch (e) {
      toastErr(e, { label: 'Retry', fn: () => setTimer(m) });
    }
  };

  const brand = brandOf(brands, ac.protocol_name);
  const sub = [brand, ac.protocol_name, ac.model_name].filter(Boolean).join(' · ');
  const tval = half ? st.temp.toFixed(1) : String(Math.round(st.temp));

  return (
    <section class={`ac m-${st.mode === 'fan_only' ? 'fan' : st.mode}${on ? '' : ' off'}`} aria-label={`${ac.name} AC`}>
      <div class="ac-head">
        <div class="t">
          <h2 class="ac-title">{ac.name}</h2>
          <p class="ac-sub">{sub}</p>
        </div>
        <button class={'power' + (pulse ? ' sent-pulse' : '')} aria-label={`${on ? 'Turn off' : 'Turn on'} ${ac.name} AC`} aria-pressed={on} onClick={power}>
          <Icon n="power" s={26} w={2.2} />
        </button>
      </div>

      <div class="ctl temp">
        <button class="step" aria-label="Lower temperature" disabled={temp.current <= lo} {...down}><Icon n="minus" s={28} w={2} /></button>
        <div aria-live="polite">
          <div class={'temp-val num' + (half ? ' half' : '')}>{tval}<span class="deg">{deg}</span></div>
          <p class="temp-cap">
            {on ? (
              <>
                <Icon n={MODE_ICON[st.mode] || 'auto'} s={16} w={2} />
                <span>{MODE_CAP[st.mode]} · Fan {FAN_NAME[st.fan] || st.fan}</span>
              </>
            ) : (
              'Your AC is off'
            )}
          </p>
        </div>
        <button class="step" aria-label="Raise temperature" disabled={temp.current >= hi} {...up}><Icon n="plus" s={28} w={2} /></button>
      </div>

      <div class="ctl">
        <Seg tall label="Mode" value={st.mode} options={MODES} onChange={(mode) => set({ mode, power: true }, MODE_CAP[mode])} />
      </div>

      <div class="ctl">
        <div class="lbl"><span>Fan speed</span></div>
        <Seg label="Fan speed" value={st.fan === 'medium_high' ? 'medium' : st.fan} options={FANS} onChange={(fan) => set({ fan }, `Fan ${FAN_NAME[fan]}`)} />
      </div>

      <div class="ctl two">
        <Pick icon="swing-v" k="Vertical" label="Vertical swing" value={st.swingv} options={SWV} trail={false} onChange={(swingv) => set({ swingv }, `Vertical ${swingv.replace('_', ' ')}`)} />
        <Pick icon="swing-h" k="Horizontal" label="Horizontal swing" value={st.swingh} options={SWH} trail={false} onChange={(swingh) => set({ swingh }, `Horizontal ${swingh.replace('_', ' ')}`)} />
      </div>

      <div class="ctl chips scroll" role="group" aria-label="Extras">
        {EXTRAS.map(([k, label, icon]) => (
          <Chip key={k} on={st[k]} icon={icon} label={label} onClick={() => set({ [k]: !st[k] }, `${label} ${st[k] ? 'off' : 'on'}`)} />
        ))}
        <Chip on={st.sleep >= 0} icon="moon" label="Sleep mode" onClick={() => set({ sleep: st.sleep >= 0 ? -1 : 0 }, `Sleep mode ${st.sleep >= 0 ? 'off' : 'on'}`)} />
      </div>

      <div class="ctl">
        <div class="lbl"><span>Sleep timer</span></div>
        {remaining > 0 ? (
          <div class="countdown">
            <Icon n="moon" s={20} />
            <span>Turns off in <b class="num">{fmtClock(remaining)}</b></span>
            <span class="sp" />
            <button class="iconbtn" aria-label="Cancel sleep timer" onClick={() => setTimer(0)}><Icon n="x" /></button>
          </div>
        ) : (
          <Seg label="Sleep timer" value="0" options={TIMER_SEG} onChange={(v) => (v === 'custom' ? setCustom(true) : v !== '0' && setTimer(v))} />
        )}
      </div>

      <div class="ac-foot">
        <button class="link-btn" onClick={() => acSend(ac.idx, { resend: true }, 'resent')}>
          <Icon n="resend" s={18} />Resend<span class="sr"> last command, the AC didn’t hear it</span>
        </button>
        <span class="faint" style={{ fontSize: '13px', flex: 1, paddingLeft: '8px' }}>AC didn’t hear it?</span>
        <button class="iconbtn" aria-label={`Edit ${ac.name} AC`} onClick={onEdit}><Icon n="edit" s={20} /></button>
      </div>

      {custom && (
        <Sheet title="Turn off after…" onClose={() => setCustom(false)}>
          <div class="chips">
            {TIMER_MORE.map(([m, label]) => <Chip key={m} toggle={false} label={label} onClick={() => setTimer(m)} />)}
          </div>
        </Sheet>
      )}
    </section>
  );
}
