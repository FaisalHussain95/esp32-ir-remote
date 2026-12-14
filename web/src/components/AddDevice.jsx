import { useState } from 'preact/hooks';
import { Modal, Tabs } from './ui.jsx';
import { AddPreset } from './AddPreset.jsx';
import { AddManual } from './AddManual.jsx';
import { AddPronto } from './AddPronto.jsx';
import { AddRaw } from './AddRaw.jsx';
import { AddFlipper } from './AddFlipper.jsx';

const TABS = [['preset', 'Preset'], ['manual', 'Code'], ['pronto', 'Pronto'], ['raw', 'Raw'], ['flipper', 'Flipper']];

export function AddDevice({ device, protocols, presets, onClose, onSaved }) {
  const [tab, setTab] = useState(device ? 'manual' : 'preset');
  const p = { device, protocols, presets, onSaved, onClose };
  return (
    <Modal title={device ? `Add button to ${device}` : 'Add device'} onClose={onClose} wide>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'preset' && <AddPreset {...p} />}
      {tab === 'manual' && <AddManual {...p} />}
      {tab === 'pronto' && <AddPronto {...p} />}
      {tab === 'raw' && <AddRaw {...p} />}
      {tab === 'flipper' && <AddFlipper {...p} />}
    </Modal>
  );
}
