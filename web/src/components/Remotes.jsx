import { useMemo, useState } from 'preact/hooks';
import { post } from '../api.js';
import { toastErr, sent } from '../toast.js';
import { Icon } from './icons.jsx';
import { Hero } from './ui.jsx';
import { DeviceView, findSlot } from './DeviceView.jsx';
import { deviceIcon, groupDevices } from '../devices.js';
import { AddDevice } from './AddDevice.jsx';

const protoLabel = (list) => {
  const count = {};
  list.forEach((c) => {
    const p = c.kind === 'raw' ? 'Raw' : c.protocol;
    count[p] = (count[p] || 0) + 1;
  });
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
};

export function Remotes({ state, codes, codesLoaded, reloadCodes, protocols, presets, refresh }) {
  const [open, setOpen] = useState(null); // device name
  const [adding, setAdding] = useState(null); // null | {device, method}
  const devices = useMemo(() => groupDevices(codes), [codes]);
  const openList = open && devices.find(([d]) => d === open);

  const power = async (dev, code) => {
    try {
      await post('/api/codes/send', { id: code.id });
      sent(`${dev} power`);
    } catch (e) {
      toastErr(e, { label: 'Retry', fn: () => power(dev, code) });
    }
  };
  const afterSave = (dev) => {
    reloadCodes();
    refresh().catch(() => {});
    if (dev) setOpen(dev);
  };

  return (
    <main class="screen">
      <div class="page-h">
        <h1>Remotes</h1>
        <span class="sp" />
        {devices.length > 0 && <button class="iconbtn filled" aria-label="Add a device" onClick={() => setAdding({})}><Icon n="plus" /></button>}
      </div>

      {!codesLoaded ? (
        <div class="tiles"><div class="sk" style={{ height: '132px' }} /><div class="sk" style={{ height: '132px' }} /></div>
      ) : devices.length === 0 ? (
        <div class="card empty">
          <Hero icon="tv" card={false} />
          <h2>Add your TV in 30 seconds</h2>
          <p class="muted">Pick the brand, tap Test power, done. Works for set-top boxes, soundbars, fans and LED strips too.</p>
          <button class="btn btn-primary btn-lg btn-block" onClick={() => setAdding({})}><Icon n="plus" s={20} />Add a device</button>
          <button class="btn btn-block" onClick={() => setAdding({ method: 'flipper' })}><Icon n="file" s={20} />Import a Flipper .ir file</button>
        </div>
      ) : (
        <div class="tiles">
          {devices.map(([dev, list]) => {
            const pw = findSlot(list, 'power');
            return (
              <div class="tile" key={dev}>
                <button class="tile-main" onClick={() => setOpen(dev)}>
                  <span class="tile-ic"><Icon n={deviceIcon(dev)} /></span>
                  <b>{dev}</b>
                  <small>{protoLabel(list)} · {list.length} button{list.length === 1 ? '' : 's'}</small>
                </button>
                {pw && <button class="iconbtn" aria-label={`Power ${dev}`} onClick={() => power(dev, pw)}><Icon n="power" s={22} /></button>}
              </div>
            );
          })}
          <button class="tile add" aria-label="Add a device" onClick={() => setAdding({})}><span><Icon n="plus" />Add device</span></button>
        </div>
      )}

      {openList && (
        <DeviceView
          device={open}
          codes={openList[1]}
          devices={devices.map(([d]) => d)}
          onBack={() => setOpen(null)}
          onRenamed={(d) => setOpen(d)}
          reloadCodes={reloadCodes}
          onAdd={() => setAdding({ device: open })}
        />
      )}
      {adding && (
        <AddDevice
          device={adding.device}
          method={adding.method}
          hasRx={!!state.has_rx}
          protocols={protocols}
          presets={presets}
          onClose={() => setAdding(null)}
          onSaved={afterSave}
        />
      )}
    </main>
  );
}
