import { useMemo, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, toastOk } from '../toast.js';
import { DeviceGrid } from './DeviceGrid.jsx';
import { ButtonEditor } from './ButtonEditor.jsx';
import { AddDevice } from './AddDevice.jsx';

export function Remotes({ codes, reloadCodes, protocols, presets, refresh }) {
  const [editMode, setEditMode] = useState(false);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(null); // null | {device}

  const devices = useMemo(() => {
    const m = new Map();
    codes.forEach((c) => {
      if (!m.has(c.device)) m.set(c.device, []);
      m.get(c.device).push(c);
    });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [codes]);

  const renameDevice = async (dev, list) => {
    const name = prompt('New device name', dev);
    if (!name || name === dev) return;
    try {
      for (const c of list) await post('/api/codes/update', { id: c.id, device: name.slice(0, 23) });
      toastOk('Renamed');
    } catch (e) {
      toastErr(e);
    }
    reloadCodes();
  };

  const deleteDevice = async (dev, list) => {
    if (!confirm(`Delete "${dev}" and its ${list.length} buttons?`)) return;
    try {
      await post('/api/codes/delete', { device: dev });
      toastOk('Deleted');
    } catch (e) {
      toastErr(e);
    }
    reloadCodes();
    refresh().catch(() => {});
  };

  return (
    <section>
      <div class="toolbar">
        <button class="primary" onClick={() => setAdding({ device: '' })}>+ Add device</button>
        {codes.length > 0 && (
          <button class={editMode ? 'on' : ''} onClick={() => setEditMode(!editMode)}>{editMode ? 'Done' : '✎ Edit'}</button>
        )}
      </div>
      {devices.length === 0 && (
        <p class="muted center">No remotes yet. Add a TV from the presets, type a code, or import a Flipper Zero file.</p>
      )}
      {devices.map(([dev, list]) => (
        <DeviceGrid
          key={dev}
          device={dev}
          codes={list}
          editMode={editMode}
          onEdit={setEditing}
          onRename={() => renameDevice(dev, list)}
          onDelete={() => deleteDevice(dev, list)}
          onAdd={() => setAdding({ device: dev })}
        />
      ))}
      {editing && (
        <ButtonEditor code={editing} devices={devices.map(([d]) => d)} onClose={() => setEditing(null)} onSaved={reloadCodes} />
      )}
      {adding && (
        <AddDevice
          device={adding.device}
          protocols={protocols}
          presets={presets}
          onClose={() => setAdding(null)}
          onSaved={() => {
            reloadCodes();
            refresh().catch(() => {});
          }}
        />
      )}
    </section>
  );
}
