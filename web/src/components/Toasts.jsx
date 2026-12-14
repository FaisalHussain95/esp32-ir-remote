import { useEffect, useState } from 'preact/hooks';
import { onToast } from '../toast.js';
import { Icon } from './icons.jsx';

const LIFE = { ok: 1200, info: 2600, err: 4500 };

export function Toasts() {
  const [t, setT] = useState(null);
  useEffect(() => {
    let timer;
    const off = onToast((x) => {
      clearTimeout(timer);
      setT(x);
      timer = setTimeout(() => setT(null), (LIFE[x.kind] || 2600) + (x.action ? 2500 : 0));
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);
  return (
    <div aria-live="polite" role="status">
      {t && (
        <div key={t.id} class={'toast ' + t.kind}>
          <span class="tic"><Icon n={t.kind === 'err' ? 'x' : t.kind === 'ok' ? 'check' : 'info'} s={16} w={2.5} /></span>
          <span>{t.msg}</span>
          {t.action && (
            <button class="act" onClick={() => { setT(null); t.action.fn(); }}>{t.action.label}</button>
          )}
        </div>
      )}
    </div>
  );
}
