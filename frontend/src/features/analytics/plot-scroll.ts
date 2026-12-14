import { useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";

/** Plot width before the real width is measured (a 390 px phone). */
const DEFAULT_PLOT_W = 296;

/**
 * A chart plot that is at least as wide as its box and scrolls sideways when the content needs
 * more room. Opens on the right end (newest months). A mouse can drag it; touch pans natively.
 * `resetKey` scrolls back to the right end when the data changes.
 */
export function usePlotScroll(contentWidth: number, resetKey: unknown) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number } | null>(null);
  const [width, setWidth] = useState(DEFAULT_PLOT_W);
  const [dragging, setDragging] = useState(false);

  // The plot is drawn 1:1 in pixels, so a fixed axis next to it always lines up.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const plotW = Math.max(contentWidth, width);
  const scrolls = plotW > width;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [resetKey, plotW]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || !scrolls || !scrollRef.current) return;
    drag.current = { x: e.clientX, left: scrollRef.current.scrollLeft };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !scrollRef.current) return;
    scrollRef.current.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
  };
  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  return {
    scrollRef,
    plotW,
    scrolls,
    dragging,
    handlers: { onPointerDown, onPointerMove, onPointerUp: endDrag, onPointerCancel: endDrag },
  };
}
