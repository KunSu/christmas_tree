'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** `items` with the one at `from` moved to `to`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

interface Slot {
  top: number;
  height: number;
}

interface DragState {
  from: number;
  to: number;
  dy: number;
}

/**
 * Drag a row by its grip to a new place in a vertical list. Pointer events,
 * so a mouse and a finger both work (the grip sets touch-action: none so the
 * page does not scroll instead). Rows are only shifted with transforms while
 * dragging; `onMove(from, to)` runs once, on release. The list scrolls when
 * the pointer nears its top or bottom edge. Arrow keys on a grip move by one.
 */
export function useDragReorder({
  count,
  onMove,
  scrollerRef,
  listRef,
}: {
  count: number;
  onMove: (from: number, to: number) => void;
  scrollerRef: React.RefObject<HTMLElement | null>;
  listRef: React.RefObject<HTMLElement | null>;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const slots = useRef<Slot[]>([]);
  const cleanup = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanup.current?.(), []);

  const start = useCallback(
    (index: number, e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const list = listRef.current;
      const scroller = scrollerRef.current;
      if (!list || !scroller) return;
      e.preventDefault();
      const rows = [...list.querySelectorAll<HTMLElement>(':scope > [data-row]')];
      slots.current = rows.map((el) => ({ top: el.offsetTop, height: el.offsetHeight }));
      const pointerId = e.pointerId;
      const startY = e.clientY;
      const startScroll = scroller.scrollTop;
      let y = startY;
      let state: DragState = { from: index, to: index, dy: 0 };
      let frame = 0;
      setDrag(state);
      document.body.style.userSelect = 'none';
      document.body.style.webkitUserSelect = 'none';

      const update = () => {
        const dy = y - startY + (scroller.scrollTop - startScroll);
        const s = slots.current;
        const centre = s[index].top + s[index].height / 2 + dy;
        let to = 0;
        s.forEach((slot, j) => {
          if (j !== index && slot.top + slot.height / 2 < centre) to++;
        });
        if (to !== state.to || dy !== state.dy) {
          state = { from: index, to, dy };
          setDrag(state);
        }
      };
      const tick = () => {
        const r = scroller.getBoundingClientRect();
        const edge = 44;
        if (y < r.top + edge) scroller.scrollTop -= 8;
        else if (y > r.bottom - edge) scroller.scrollTop += 8;
        update();
        frame = requestAnimationFrame(tick);
      };
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        ev.preventDefault();
        y = ev.clientY;
      };
      const finish = (commit: boolean) => (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        y = ev.clientY;
        update();
        stop();
        setDrag(null);
        if (commit && state.to !== state.from) onMove(state.from, state.to);
      };
      const up = finish(true);
      const cancel = finish(false);
      const stop = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        document.body.style.userSelect = '';
        document.body.style.webkitUserSelect = '';
        cleanup.current = null;
      };
      cleanup.current = stop;
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      frame = requestAnimationFrame(tick);
    },
    [listRef, scrollerRef, onMove],
  );

  const onKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent) => {
      const to = e.key === 'ArrowUp' ? index - 1 : e.key === 'ArrowDown' ? index + 1 : null;
      if (to === null) return;
      e.preventDefault();
      if (to >= 0 && to < count) onMove(index, to);
    },
    [count, onMove],
  );

  /** How far row `j` is shifted right now (px). */
  const offsetOf = (j: number): number => {
    if (!drag) return 0;
    const { from, to, dy } = drag;
    if (j === from) return dy;
    const s = slots.current;
    const gap = s.length > 1 ? s[1].top - s[0].top - s[0].height : 0;
    const space = s[from].height + gap;
    if (from < to && j > from && j <= to) return -space;
    if (to < from && j >= to && j < from) return space;
    return 0;
  };

  return { dragging: drag ? drag.from : null, start, onKeyDown, offsetOf };
}
