import { useEffect, useRef } from 'preact/hooks';

// Calls fn now and again after the delay it returns (ms) while the page is visible;
// stops when hidden and polls immediately when the tab comes back.
export function usePolling(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let alive = true;
    let busy = false;
    let timer;
    const visible = () => document.visibilityState === 'visible';
    const tick = async () => {
      clearTimeout(timer);
      if (busy || !alive || !visible()) return;
      busy = true;
      let next = 3000;
      try {
        next = (await ref.current()) || 3000;
      } catch {
        /* the callback reports its own errors */
      }
      busy = false;
      if (alive && visible()) timer = setTimeout(tick, next);
    };
    const onVis = () => visible() && tick();
    tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
}

export const buzz = () => navigator.vibrate && navigator.vibrate(8);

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
      buzz();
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

// Press-and-hold auto repeat: first step on press, then after 400 ms every 250 ms.
// Keyboard activation (click with no pointer) also steps once.
export function useHold(fn) {
  const r = useRef({ t: null, i: null, pointer: false });
  const f = useRef(fn);
  f.current = fn;
  const step = () => f.current();
  const stop = () => {
    clearTimeout(r.current.t);
    clearInterval(r.current.i);
  };
  useEffect(() => stop, []);
  return {
    onPointerDown: (e) => {
      if (e.button) return;
      r.current.pointer = true;
      buzz();
      step();
      stop();
      r.current.t = setTimeout(() => (r.current.i = setInterval(step, 250)), 400);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e) => e.preventDefault(),
    onClick: () => {
      if (r.current.pointer) {
        r.current.pointer = false;
        return;
      }
      step();
    },
  };
}
