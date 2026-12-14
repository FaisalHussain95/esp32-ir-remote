import { useEffect, useRef } from 'preact/hooks';

// Calls fn now and every `ms` while the page is visible (immediately again when it becomes visible).
export function usePolling(fn, ms) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let alive = true;
    let busy = false;
    let timer;
    const visible = () => document.visibilityState === 'visible';
    const tick = async () => {
      clearTimeout(timer);
      if (busy || !alive) return;
      busy = true;
      try {
        if (visible()) await ref.current();
      } catch {
        /* reported by the caller */
      }
      busy = false;
      if (alive) timer = setTimeout(tick, ms);
    };
    const onVis = () => visible() && tick();
    tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ms]);
}

// Long press (ms) vs tap on the same element. Returns props to spread on the element.
export function useLongPress(onTap, onLong, ms = 550) {
  const t = useRef(null);
  const fired = useRef(false);
  const clear = () => {
    clearTimeout(t.current);
    t.current = null;
  };
  return {
    onPointerDown: () => {
      fired.current = false;
      clear();
      t.current = setTimeout(() => {
        fired.current = true;
        if (navigator.vibrate) navigator.vibrate(20);
        onLong();
      }, ms);
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e) => e.preventDefault(),
    onClick: () => {
      if (fired.current) {
        fired.current = false;
        return;
      }
      onTap();
    },
  };
}
