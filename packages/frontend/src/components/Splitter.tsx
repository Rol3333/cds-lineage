import { useCallback, useRef } from "react";

export const MIN_CONTENT_RATIO = 0.15;
export const MAX_CONTENT_RATIO = 0.6;
export const DEFAULT_CONTENT_RATIO = 1 / 3;

interface SplitterProps {
  /** Current content-panel fraction of the split container (0..1). */
  ratio: number;
  onRatioChange: (ratio: number) => void;
  /** Double-click resets to the default split. */
  onReset: () => void;
}

const KEYBOARD_STEP = 0.02;

function clamp(ratio: number): number {
  return Math.min(MAX_CONTENT_RATIO, Math.max(MIN_CONTENT_RATIO, ratio));
}

/**
 * Vertical drag splitter between the graph and the inspector panel.
 *
 * Keyboard accessible: focusable separator with ARIA semantics; Arrow keys
 * resize (ArrowLeft grows the right-hand panel), double-click resets.
 */
export default function Splitter({ ratio, onRatioChange, onReset }: SplitterProps) {
  const dragging = useRef(false);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      dragging.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      document.body.classList.add("splitter-dragging");
    },
    [],
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!dragging.current) return;
      const container = event.currentTarget.parentElement;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const next = (rect.right - event.clientX) / rect.width;
      onRatioChange(clamp(next));
    },
    [onRatioChange],
  );

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    event.currentTarget.releasePointerCapture(event.pointerId);
    document.body.classList.remove("splitter-dragging");
  }, []);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onRatioChange(clamp(ratio + KEYBOARD_STEP));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onRatioChange(clamp(ratio - KEYBOARD_STEP));
      }
    },
    [onRatioChange, ratio],
  );

  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize graph and inspector panels"
      aria-valuenow={Math.round(ratio * 100)}
      aria-valuemin={Math.round(MIN_CONTENT_RATIO * 100)}
      aria-valuemax={Math.round(MAX_CONTENT_RATIO * 100)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
      title="Drag to resize · double-click to reset"
    />
  );
}
