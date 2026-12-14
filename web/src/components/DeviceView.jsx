import { useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk, sent } from '../toast.js';
import { useLongPress } from '../hooks.js';
import { Icon } from './icons.jsx';
import { SubPage, Row, Dialog, Sheet, Field, Input } from './ui.jsx';
import { ButtonEditor } from './ButtonEditor.jsx';

// Standard button names → layout slots (names normalised: lower case, no spaces/underscores).
const ALIASES = {
  power: ['power', 'pwr', 'onoff', 'powertoggle', 'standby'],
  mute: ['mute'],
  source: ['source', 'input', 'tv/av', 'av', 'inputs'],
  volup: ['vol+', 'volup', 'volume+', 'volumeup'],
  voldn: ['vol-', 'voldown', 'voldn', 'volume-', 'volumedown'],
  chup: ['ch+', 'chup', 'channel+', 'channelup', 'prog+', 'p+', 'chnext'],
  chdn: ['ch-', 'chdown', 'chdn', 'channel-', 'channeldown', 'prog-', 'p-', 'chprev'],
  up: ['up', 'arrowup', 'cursorup'],
  down: ['down', 'arrowdown', 'cursordown'],
  left: ['left', 'arrowleft', 'cursorleft'],
  right: ['right', 'arrowright', 'cursorright'],
  ok: ['ok', 'enter', 'select', 'center'],
  back: ['back', 'return'],
  home: ['home', 'smarthub'],
  menu: ['menu'],
  guide: ['guide', 'epg'],
  info: ['info', 'display'],
};
for (let d = 0; d <= 9; d++) ALIASES['d' + d] = [String(d), 'digit' + d, 'num' + d];
const LOOKUP = {};
Object.entries(ALIASES).forEach(([slot, names]) => names.forEach((n) => (LOOKUP[n] = slot)));
const norm = (s) => s.toLowerCase().replace(/[\s_]+/g, '');
export const findSlot = (codes, slot) => codes.find((c) => LOOKUP[norm(c.name)] === slot);

// Any pressable that sends a stored code: tap = send, long-press (or tap in edit mode) = edit.
function Send({ code, cls = '', label, editMode, onEdit, children }) {
  const [flash, setFlash] = useState('');
  const send = async () => {
    if (editMode) return onEdit(code);
    try {
      await post('/api/codes/send', { id: code.id });
      setFlash(' sent');
      sent(code.name);
    } catch (e) {
      setFlash(' fail');
      toastErr(`${code.name}: ${e.message}`, { label: 'Retry', fn: send });
    }
    setTimeout(() => setFlash(''), 420);
  };
  const lp = useLongPress(send, () => onEdit(code));
  return (
    <button class={cls + flash + (editMode ? ' editing' : '')} aria-label={label} {...lp}>
      {children || <span class="kl">{code.name}</span>}
    </button>
  );
}

export function DeviceView({ device, codes, devices, onBack, onRenamed, reloadCodes, onAdd }) {
  const [editMode, setEditMode] = useState(false);
  const [editing, setEditing] = useState(null);
  const [numpad, setNumpad] = useState(false);
  const [rename, setRename] = useState(null);
  const [confirmDel, setConfirmDel] = useState(false);

  const slots = {};
  codes.forEach((c) => {
    const s = LOOKUP[norm(c.name)];
    if (s && !slots[s]) slots[s] = c;
  });
  const tv = slots.power && (slots.volup || slots.chup || slots.up || slots.ok);
  const used = new Set(tv ? Object.values(slots).map((c) => c.id) : []);
  const rest = codes.filter((c) => !used.has(c.id));
  const p = { editMode, onEdit: setEditing };
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, null];
  const hasDigits = digits.some((d) => d !== null && slots['d' + d]);
  const hasPad = ['up', 'down', 'left', 'right', 'ok'].some((s) => slots[s]);

  const key = (s, icon, text) =>
    slots[s] && (
      <Send key={s} code={slots[s]} cls="key" label={text} {...p}>
        <Icon n={icon} s={22} /><span>{text}</span>
      </Send>
    );
  const pad = (s, icon) =>
    slots[s] ? (
      <Send code={slots[s]} cls={s} label={slots[s].name} {...p}>{icon ? <Icon n={icon} s={28} w={2} /> : 'OK'}</Send>
    ) : (
      <button class={s} disabled aria-hidden="true" tabIndex={-1}>{icon ? <Icon n={icon} s={28} w={2} /> : 'OK'}</button>
    );
  const rocker = (upS, dnS, upIcon, dnIcon, text, aria) =>
    (slots[upS] || slots[dnS]) && (
      <div class="rocker" role="group" aria-label={aria}>
        {slots[upS] ? <Send code={slots[upS]} label={`${aria} up`} {...p}><Icon n={upIcon} s={26} w={2} /></Send> : <button disabled aria-hidden="true"><Icon n={upIcon} s={26} w={2} /></button>}
        <span class="rl">{text}</span>
        {slots[dnS] ? <Send code={slots[dnS]} label={`${aria} down`} {...p}><Icon n={dnIcon} s={26} w={2} /></Send> : <button disabled aria-hidden="true"><Icon n={dnIcon} s={26} w={2} /></button>}
      </div>
    );

  const doRename = async () => {
    const name = rename.trim().slice(0, 23);
    if (!name || name === device) return setRename(null);
    try {
      for (const c of codes) await post('/api/codes/update', { id: c.id, device: name });
      toastOk('Renamed');
      setRename(null);
      await reloadCodes();
      onRenamed(name);
    } catch (e) {
      toastErr(e);
    }
  };
  const doDelete = async () => {
    try {
      await post('/api/codes/delete', { device });
      toastOk(`${device} deleted`);
      onBack();
      reloadCodes();
    } catch (e) {
      toastErr(e);
    }
  };

  const right = (
    <button class={'btn btn-ghost btn-sm'} aria-pressed={editMode} onClick={() => setEditMode(!editMode)}>
      <Icon n={editMode ? 'check' : 'edit'} s={18} />{editMode ? 'Done' : 'Edit'}
    </button>
  );

  return (
    <SubPage title={device} onBack={onBack} right={right}>
      <div class="remote">
        {editMode && (
          <div class="group" style={{ width: '100%' }}>
            <Row icon="plus" title="Add a button" chev onClick={onAdd} />
            <Row icon="edit" title="Rename device" chev onClick={() => setRename(device)} />
            <Row icon="trash" title="Delete device" sub={`${codes.length} buttons`} cls="danger" onClick={() => setConfirmDel(true)} />
          </div>
        )}
        {editMode && <p class="muted center" style={{ fontSize: '14px' }}>Tap any button to rename, move or delete it.</p>}

        {tv && (
          <>
            <div class="rrow">
              <Send code={slots.power} cls="key round power" label="Power" {...p}><Icon n="power" s={24} w={2} /></Send>
              <span class="sp" />
              {key('source', 'input', 'Input')}
              {key('mute', 'mute', 'Mute')}
            </div>
            {hasPad && (
              <div class="dpad" role="group" aria-label="Navigation">
                {pad('up', 'chev-u')}
                {pad('down', 'chev-d')}
                {pad('left', 'chev-l')}
                {pad('right', 'chev-r')}
                {pad('ok')}
              </div>
            )}
            {(slots.back || slots.home || slots.menu) && (
              <div class="rrow" style={{ justifyContent: 'center' }}>
                {key('back', 'back', 'Back')}
                {key('home', 'home', 'Home')}
                {key('menu', 'menu', 'Menu')}
              </div>
            )}
            <div class="rrow" style={{ alignItems: 'stretch', justifyContent: 'space-between' }}>
              {rocker('volup', 'voldn', 'plus', 'minus', 'VOL', 'Volume') || <span />}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', justifyContent: 'center' }}>
                {slots.guide && <Send code={slots.guide} cls="key" {...p} />}
                {key('info', 'info', 'Info')}
              </div>
              {rocker('chup', 'chdn', 'chev-u', 'chev-d', 'CH', 'Channel') || <span />}
            </div>
            {hasDigits && (
              <>
                <button class="pick" aria-expanded={numpad} onClick={() => setNumpad(!numpad)}>
                  <Icon n="grid" s={20} />
                  <span class="kv"><span class="v">Number pad</span></span>
                  <Icon n={numpad ? 'chev-u' : 'chev-d'} s={20} />
                </button>
                {numpad && (
                  <div class="numpad">
                    {digits.map((d, i) =>
                      d !== null && slots['d' + d] ? (
                        <Send key={i} code={slots['d' + d]} cls="key" label={String(d)} {...p}><span class="digit">{d}</span></Send>
                      ) : (
                        <span key={i} />
                      )
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}

        {rest.length > 0 && (
          <div style={{ width: '100%' }}>
            <div class="lbl"><span>{tv ? 'More buttons' : 'Buttons'}</span><span class="faint">Long-press to edit</span></div>
            <div class="numpad">
              {rest.map((c) => <Send key={c.id} code={c} cls="key" {...p} />)}
            </div>
          </div>
        )}
      </div>

      {editing && <ButtonEditor code={editing} devices={devices} onClose={() => setEditing(null)} onSaved={reloadCodes} />}
      {rename !== null && (
        <Sheet title="Rename device" onClose={() => setRename(null)}>
          <Field label="Device name"><Input value={rename} onInput={setRename} maxLength={23} /></Field>
          <button class="btn btn-primary btn-lg btn-block" disabled={!rename.trim()} onClick={doRename}>Save</button>
        </Sheet>
      )}
      {confirmDel && (
        <Dialog label="Delete device" onClose={() => setConfirmDel(false)}>
          <h2>Delete {device}?</h2>
          <p class="muted" style={{ marginBottom: '16px' }}>All {codes.length} buttons are removed. Schedules that press them stop working.</p>
          <div class="two">
            <button class="btn" onClick={() => setConfirmDel(false)}>Cancel</button>
            <button class="btn btn-danger solid" onClick={doDelete}>Delete</button>
          </div>
        </Dialog>
      )}
    </SubPage>
  );
}
