import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './icons.jsx';

function useEscape(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && ref.current && ref.current();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);
}

function useFocusIn() {
  const el = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    if (el.current) el.current.focus({ preventScroll: true });
    return () => prev && prev.focus && prev.focus({ preventScroll: true });
  }, []);
  return el;
}

// Bottom sheet (centered dialog on tablets): handle, 28 px radius, scrim behind.
export function Sheet({ title, onClose, onBack, children, label }) {
  useEscape(onBack || onClose);
  const el = useFocusIn();
  return (
    <>
      <div class="scrim" onClick={onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label={label || title} tabIndex={-1} ref={el}>
        <div class="grab" />
        <div class="sheet-h">
          {onBack && <button class="iconbtn" aria-label="Back" onClick={onBack}><Icon n="chev-l" /></button>}
          <h2>{title}</h2>
          <button class="iconbtn" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
        </div>
        {children}
      </div>
    </>
  );
}

// Centered dialog (destructive confirm, restart progress).
export function Dialog({ label, onClose, solid, children }) {
  useEscape(onClose);
  const el = useFocusIn();
  return (
    <>
      <div class={'scrim top' + (solid ? ' solid' : '')} onClick={onClose} />
      <div class="dialog" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={el}>{children}</div>
    </>
  );
}

// Full-height page pushed over a tab (sub top bar with back / cancel).
export function SubPage({ title, onBack, close, right, full, children, conn }) {
  useEscape(onBack);
  const el = useFocusIn();
  return (
    <div class={'subpage' + (full ? ' full' : '')} role="dialog" aria-label={title} tabIndex={-1} ref={el}>
      <header class="topbar sub">
        {onBack && (
          <button class="iconbtn" aria-label={close ? 'Cancel' : 'Back'} onClick={onBack}>
            <Icon n={close ? 'x' : 'chev-l'} />
          </button>
        )}
        <span class="name">{title}</span>
        {conn}
        <span class="end">{right}</span>
      </header>
      <main class="screen">{children}</main>
    </div>
  );
}

// Segmented control: options = [[value, label, icon?], ...]
export function Seg({ value, options, onChange, tall, label }) {
  return (
    <div class={'seg' + (tall ? ' tall' : '')} role="radiogroup" aria-label={label}>
      {options.map(([v, text, icon]) => (
        <button key={v} role="radio" aria-checked={v === value} class={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {icon && <Icon n={icon} s={tall ? 22 : 16} w={tall ? 1.75 : 2} />}
          <span>{text}</span>
        </button>
      ))}
    </div>
  );
}

export function Chip({ on, label, icon, onClick, toggle = true }) {
  return (
    <button class={'chip' + (on ? ' on' : '')} aria-pressed={toggle ? !!on : undefined} onClick={onClick}>
      {icon && <Icon n={icon} s={16} w={2} />}
      {label}
    </button>
  );
}

export function Switch({ on, onChange, label }) {
  return (
    <span class="switch-hit">
      <button class={'switch' + (on ? ' on' : '')} role="switch" aria-checked={!!on} aria-label={label} onClick={(e) => { e.stopPropagation(); onChange(!on); }} />
    </span>
  );
}

// Pick button with a native <select> laid over it (keyboard + screen reader friendly).
export function Pick({ icon, k, value, options, onChange, label, trail = true }) {
  const cur = options.find(([v]) => String(v) === String(value));
  return (
    <div class="pick">
      {icon && <Icon n={icon} s={20} />}
      <span class="kv">
        {k && <span class="k">{k}</span>}
        <span class="v">{cur ? cur[1] : value}</span>
      </span>
      {trail && <Icon n="chev-d" s={20} />}
      <select value={String(value)} aria-label={label || k} onChange={(e) => onChange(e.currentTarget.value)}>
        {options.map(([v, text]) => <option key={v} value={String(v)}>{text}</option>)}
      </select>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label class="field">
      <span class="fl">{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

// Text input inside the design's .input shell.
export function Input({ value, onInput, icon, after, area, ...rest }) {
  return (
    <span class={'input' + (area ? ' area' : '')}>
      {icon && <Icon n={icon} s={20} />}
      {area ? (
        <textarea value={value} onInput={(e) => onInput(e.currentTarget.value)} {...rest} />
      ) : (
        <input value={value} onInput={(e) => onInput(e.currentTarget.value)} {...rest} />
      )}
      {after}
    </span>
  );
}

export function Select({ value, options, onChange, ...rest }) {
  return (
    <span class="input">
      <select value={String(value)} onChange={(e) => onChange(e.currentTarget.value)} {...rest}>
        {options.map(([v, text]) => <option key={v} value={String(v)}>{text}</option>)}
      </select>
      <Icon n="chev-d" s={18} cls="chev" />
    </span>
  );
}

// Group row: icon, title, subtitle, value, chevron. `as` = 'div' for static rows.
export function Row({ icon, title, sub, value, chev, onClick, cls = '', children, iconCls = '' }) {
  const inner = (
    <>
      {icon && <span class={'ri ' + iconCls}><Icon n={icon} s={18} /></span>}
      <span class="rt">
        <b>{title}</b>
        {sub && <small>{sub}</small>}
      </span>
      {value !== undefined && <span class="rv">{value}</span>}
      {children}
      {chev && <Icon n="chev-r" s={18} w={2} cls="chev" />}
    </>
  );
  return onClick ? (
    <button class={'row ' + cls} onClick={onClick}>{inner}</button>
  ) : (
    <div class={'row ' + cls}>{inner}</div>
  );
}

export function Banner({ kind = '', icon, title, children }) {
  return (
    <div class={'banner ' + kind} role={kind === 'err' ? 'alert' : undefined}>
      <Icon n={icon || (kind === 'info' ? 'info' : 'alert')} s={20} />
      <span>
        {title && <b>{title}</b>}
        {children}
      </span>
    </div>
  );
}

const CONF = {
  high: ['ver', 'check', 'Verified'],
  medium: ['lik', 'info', 'Likely'],
  low: ['exp', 'alert', 'Experimental'],
};
export function Badge({ confidence, text }) {
  const [cls, icon, label] = CONF[confidence] || CONF.medium;
  return <span class={'badge ' + cls}><Icon n={icon} s={14} w={2.4} />{text || label}</span>;
}

export function Progress({ pct, label }) {
  return (
    <div class="progress" role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin="0" aria-valuemax="100">
      <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

// Checklist used by setup and firmware restart: items = [[text, 'done'|'now'|'todo']]
export function Steps({ items }) {
  return (
    <ol class="steps">
      {items.map(([text, st], i) => (
        <li key={i} class={st}>
          {st === 'now' ? <span class="spin" /> : <span class={'st' + (st === 'done' ? ' done' : '')}>{st === 'done' && <Icon n="check" s={16} w={2.6} />}</span>}
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}

export function Tips({ items }) {
  return (
    <ul class="tips">
      {items.map(([icon, text], i) => (
        <li key={i}><span class="ri"><Icon n={icon} s={18} /></span><span>{text}</span></li>
      ))}
    </ul>
  );
}

export function Hero({ icon, kind = '', card = true, small }) {
  return (
    <div class={(card ? 'card ' : '') + 'hero ' + kind}>
      <span class={'ring' + (small ? ' sm' : '')}><Icon n={icon} s={small ? 40 : 52} w={1.5} /></span>
    </div>
  );
}

// Wi-Fi strength as 4 bars.
export function Bars({ rssi }) {
  const n = rssi >= -55 ? 4 : rssi >= -67 ? 3 : rssi >= -78 ? 2 : 1;
  return (
    <span class="bars" role="img" aria-label={`Signal ${n} of 4`}>
      {[5, 8, 11, 14].map((h, i) => <i key={h} class={i < n ? 'on' : ''} style={{ height: h + 'px' }} />)}
    </span>
  );
}

export const fmtDuration = (s) => {
  s = Math.max(0, Math.round(s));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min` : `${s} s`;
};

export const fmtClock = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
};

export const fmtBytes = (b) => {
  if (b == null) return '–';
  if (b >= 1 << 20) return (b / (1 << 20)).toFixed(1) + ' MB';
  if (b >= 1024) return Math.round(b / 1024) + ' KB';
  return b + ' B';
};
