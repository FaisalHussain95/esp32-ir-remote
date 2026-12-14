import { useEffect, useState } from 'preact/hooks';
import { onToast } from '../toast.js';

export function Toasts() {
  const [list, setList] = useState([]);
  useEffect(
    () =>
      onToast((t) => {
        setList((l) => [...l.slice(-3), t]);
        setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), t.kind === 'err' ? 5000 : 3000);
      }),
    []
  );
  return (
    <div class="toasts" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} class={'toast ' + t.kind} onClick={() => setList((l) => l.filter((x) => x.id !== t.id))}>
          {t.msg}
        </div>
      ))}
    </div>
  );
}
