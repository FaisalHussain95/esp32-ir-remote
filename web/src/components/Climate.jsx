import { useState } from 'preact/hooks';
import { Icon } from './icons.jsx';
import { Hero } from './ui.jsx';
import { AcCard } from './AcCard.jsx';
import { AcEditor } from './AcEditor.jsx';
import { FindMyAcWizard } from './FindMyAcWizard.jsx';

export function Climate({ state, refresh, acSend, acLocal, protocols, presets }) {
  const [edit, setEdit] = useState(null); // null | -1 (add) | idx
  const [wizard, setWizard] = useState(null); // null | {idx, name}
  const [page, setPage] = useState(0);
  const acs = state.acs || [];
  const saved = () => refresh().catch(() => {});

  const onScroll = (e) => {
    const el = e.currentTarget;
    setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  };

  return (
    <main class="screen">
      <div class="page-h">
        <h1>Climate</h1>
        {acs.length > 1 && (
          <div class="dots" role="img" aria-label={`AC ${page + 1} of ${acs.length}`}>
            {acs.map((a, i) => <i key={a.idx} class={i === page ? 'on' : ''} />)}
          </div>
        )}
        <span class="sp" />
        {acs.length > 0 && acs.length < 8 && (
          <button class="iconbtn filled" aria-label="Add an AC" onClick={() => setEdit(-1)}><Icon n="plus" /></button>
        )}
      </div>

      {acs.length === 0 ? (
        <div class="card empty">
          <Hero icon="ac" card={false} />
          <h2>Let’s add your first AC</h2>
          <p class="muted">Not sure of the brand? We’ll find it for you in about a minute.</p>
          <button class="btn btn-primary btn-lg btn-block" onClick={() => setWizard({ idx: -1 })}><Icon n="target" s={20} />Find my AC</button>
          <button class="btn btn-block" onClick={() => setEdit(-1)}>I know the brand</button>
        </div>
      ) : (
        <div class="pager" onScroll={onScroll}>
          {acs.map((ac) => (
            <AcCard key={ac.idx} ac={ac} brands={presets.ac_brands} acSend={acSend} acLocal={acLocal} refresh={refresh} onEdit={() => setEdit(ac.idx)} />
          ))}
        </div>
      )}

      {edit !== null && (
        <AcEditor
          ac={acs.find((a) => a.idx === edit)}
          idx={edit}
          protocols={protocols}
          brands={presets.ac_brands}
          onClose={() => setEdit(null)}
          onSaved={saved}
          onFind={(name) => {
            setWizard({ idx: edit, name });
            setEdit(null);
          }}
        />
      )}
      {wizard && (
        <FindMyAcWizard
          idx={wizard.idx}
          name={wizard.name}
          protocols={protocols}
          brands={presets.ac_brands}
          onClose={() => setWizard(null)}
          onSaved={saved}
          onPickBrand={() => {
            setEdit(wizard.idx);
            setWizard(null);
          }}
        />
      )}
    </main>
  );
}
