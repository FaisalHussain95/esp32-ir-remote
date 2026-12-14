import { useRef, useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { Sheet } from './ui.jsx';
import { AddPreset } from './AddPreset.jsx';
import { AddManual } from './AddManual.jsx';
import { AddPronto } from './AddPronto.jsx';
import { AddFlipper } from './AddFlipper.jsx';

function Method({ icon, title, sub, badge, onClick }) {
  return (
    <button class="row tall" onClick={onClick}>
      <span class="ri lg"><Icon n={icon} s={22} /></span>
      <span class="rt">
        <b>{title}{badge && <span class="badge ver" style={{ marginLeft: '6px' }}>{badge}</span>}</b>
        <small>{sub}</small>
      </span>
      <Icon n="chev-r" s={18} w={2} cls="chev" />
    </button>
  );
}

const TITLES = { manual: 'Enter a code', pronto: 'Pronto or raw timings' };

// "Add a device" sheet: method list, then the chosen method (Flipper import is a full page).
export function AddDevice({ device, method: m0, protocols, presets, onClose, onSaved }) {
  const [method, setMethod] = useState(m0 || null);
  const [title, setTitle] = useState('');
  const back = useRef(null); // set by AddPreset to step back inside its own levels

  if (method === 'flipper') {
    return <AddFlipper device={device} onClose={onClose} onBack={m0 ? onClose : () => setMethod(null)} onSaved={onSaved} />;
  }
  const p = { device, protocols, presets, onSaved, onClose, setTitle, back, other: () => setMethod(null) };
  const goBack = () => (back.current ? back.current() : setMethod(null));

  return (
    <Sheet
      title={method ? (method === 'preset' ? title : TITLES[method]) || 'From presets' : device ? `Add to ${device}` : 'Add a device'}
      label="Add a device"
      onClose={onClose}
      onBack={method ? goBack : undefined}
    >
      {!method && (
        <>
          <div class="group">
            <Method icon="grid" title="From presets" badge="Recommended" sub="Pick category and brand. Fastest." onClick={() => setMethod('preset')} />
            <Method icon="file" title="Import a file" sub="Flipper Zero .ir file" onClick={() => setMethod('flipper')} />
          </div>
          <div class="group-t" style={{ padding: '4px 4px 0' }}>Advanced</div>
          <div class="group">
            <Method icon="code" title="Enter a code" sub="Protocol, hex value, bits" onClick={() => setMethod('manual')} />
            <Method icon="signal" title="Pronto hex or raw timings" sub="Paste from an IR database" onClick={() => setMethod('pronto')} />
          </div>
        </>
      )}
      {method === 'preset' && <AddPreset {...p} />}
      {method === 'manual' && <AddManual {...p} />}
      {method === 'pronto' && <AddPronto {...p} />}
    </Sheet>
  );
}
