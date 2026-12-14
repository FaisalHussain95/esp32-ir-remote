import { useState } from 'preact/hooks';
import { AcCard } from './AcCard.jsx';
import { AcEditor } from './AcEditor.jsx';

export function Climate({ state, refresh, acSend, acLocal, protocols, presets }) {
  const [edit, setEdit] = useState(null); // null | -1 (add) | idx
  const acs = state.acs || [];
  return (
    <section>
      {acs.length === 0 && <p class="muted center">No air conditioner yet.</p>}
      {acs.map((ac) => (
        <AcCard key={ac.idx} ac={ac} acSend={acSend} acLocal={acLocal} refresh={refresh} onEdit={() => setEdit(ac.idx)} />
      ))}
      {acs.length < 8 && (
        <button class="wide ghost" onClick={() => setEdit(-1)}>+ Add air conditioner</button>
      )}
      {edit !== null && (
        <AcEditor
          ac={acs.find((a) => a.idx === edit)}
          idx={edit}
          protocols={protocols}
          brands={presets.ac_brands}
          onClose={() => setEdit(null)}
          onSaved={() => refresh().catch(() => {})}
        />
      )}
    </section>
  );
}
