import { useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr } from '../toast.js';
import { useLongPress } from '../hooks.js';

// Standard button names → layout slots (names are normalised: lower case, no spaces/underscores).
const ALIASES = {
  power: ['power', 'pwr', 'onoff', 'powertoggle', 'standby'],
  mute: ['mute'],
  source: ['source', 'input', 'tv/av', 'av'],
  volup: ['vol+', 'volup', 'volume+', 'volumeup'],
  voldn: ['vol-', 'voldown', 'voldn', 'volume-', 'volumedown'],
  chup: ['ch+', 'chup', 'channel+', 'channelup', 'prog+', 'p+'],
  chdn: ['ch-', 'chdown', 'chdn', 'channel-', 'channeldown', 'prog-', 'p-'],
  up: ['up', 'arrowup', 'cursorup'],
  down: ['down', 'arrowdown', 'cursordown'],
  left: ['left', 'arrowleft', 'cursorleft'],
  right: ['right', 'arrowright', 'cursorright'],
  ok: ['ok', 'enter', 'select', 'center'],
  back: ['back', 'return'],
  home: ['home', 'smarthub'],
  menu: ['menu', 'settings'],
  exit: ['exit'],
};
for (let d = 0; d <= 9; d++) ALIASES['d' + d] = [String(d), 'digit' + d, 'num' + d];
const LOOKUP = {};
Object.entries(ALIASES).forEach(([slot, names]) => names.forEach((n) => (LOOKUP[n] = slot)));
const norm = (s) => s.toLowerCase().replace(/[\s_]+/g, '');

const LABEL = { power: '⏻', volup: 'Vol +', voldn: 'Vol −', chup: 'Ch +', chdn: 'Ch −', up: '▲', down: '▼', left: '◀', right: '▶', ok: 'OK', mute: '🔇' };

// Rows of slots for the TV layout ('' = spacer).
const TV_ROWS = [
  ['power', 'source', 'mute'],
  ['volup', 'home', 'chup'],
  ['voldn', 'menu', 'chdn'],
  ['back', 'up', 'exit'],
  ['left', 'ok', 'right'],
  ['', 'down', ''],
  ['d1', 'd2', 'd3'],
  ['d4', 'd5', 'd6'],
  ['d7', 'd8', 'd9'],
  ['', 'd0', ''],
];

function Key({ code, label, cls, editMode, onEdit }) {
  const [flash, setFlash] = useState('');
  const send = async () => {
    if (editMode) return onEdit(code);
    setFlash(' sent');
    try {
      await post('/api/codes/send', { id: code.id });
    } catch (e) {
      setFlash(' fail');
      toastErr(`${code.name}: ${e.message}`);
    }
    setTimeout(() => setFlash(''), 350);
  };
  const lp = useLongPress(send, () => onEdit(code));
  return (
    <button class={'key' + (cls || '') + flash + (editMode ? ' editing' : '')} title={code.name} {...lp}>
      {label || code.name}
    </button>
  );
}

export function DeviceGrid({ device, codes, editMode, onEdit, onRename, onDelete, onAdd }) {
  const slots = {};
  codes.forEach((c) => {
    const s = LOOKUP[norm(c.name)];
    if (s && !slots[s]) slots[s] = c;
  });
  const tv = slots.power && (slots.volup || slots.chup || slots.up || slots.ok);
  const used = new Set(tv ? Object.values(slots).map((c) => c.id) : []);
  const rest = codes.filter((c) => !used.has(c.id));
  const rows = tv ? TV_ROWS.filter((r) => r.some((s) => s && slots[s])) : [];

  return (
    <div class="card">
      <div class="card-head">
        <h3>{device}</h3>
        {editMode && (
          <div class="head-actions">
            <button class="icon" onClick={onAdd} aria-label="Add button">＋</button>
            <button class="icon" onClick={onRename} aria-label="Rename device">✎</button>
            <button class="icon danger" onClick={onDelete} aria-label="Delete device">🗑</button>
          </div>
        )}
      </div>
      {tv && (
        <div class="tvgrid">
          {rows.map((r, i) =>
            r.map((s, j) =>
              s && slots[s] ? (
                <Key key={s} code={slots[s]} label={LABEL[s]} cls={s === 'power' ? ' red' : ['up', 'down', 'left', 'right', 'ok'].includes(s) ? ' pad' : ''} editMode={editMode} onEdit={onEdit} />
              ) : (
                <span key={i + '-' + j} class="spacer" />
              )
            )
          )}
        </div>
      )}
      {rest.length > 0 && (
        <div class="grid">
          {rest.map((c) => (
            <Key key={c.id} code={c} editMode={editMode} onEdit={onEdit} />
          ))}
        </div>
      )}
      {editMode && <p class="muted small">Tap a button to edit it. Outside edit mode, long-press does the same.</p>}
    </div>
  );
}
