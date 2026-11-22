import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** The most selected text one explain request carries; the prompt cuts it further to the on-device budget. */
export const MAX_SELECTION_CHARS = 1_500;

/**
 * The words the learner has selected inside `container`. The text is kept when the selection moves out of the reader
 * (pressing a button in the explain bar clears the browser's selection in some browsers) and dropped when they click
 * inside the reader again, so the explain bar always knows what they meant.
 */
export function useReaderSelection(container: RefObject<HTMLElement | null>) {
  const [text, setText] = useState("");
  // The live selection is gone by the time a toolbar button runs (the press clears it). This is the range from when the words were selected.
  const rangeRef = useRef<Range | null>(null);

  useEffect(() => {
    const onChange = () => {
      const root = container.current;
      const selection = document.getSelection();
      if (!root || !selection) return;
      const inside = selection.anchorNode !== null && root.contains(selection.anchorNode);
      if (inside && !selection.isCollapsed && selection.rangeCount > 0) {
        rangeRef.current = selection.getRangeAt(0).cloneRange();
        setText(selection.toString().replace(/\s+/g, " ").trim().slice(0, MAX_SELECTION_CHARS));
      } else if (inside) {
        rangeRef.current = null;
        setText("");
      }
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [container]);

  const clear = useCallback(() => {
    rangeRef.current = null;
    setText("");
    document.getSelection()?.removeAllRanges();
  }, []);

  const savedRange = useCallback(() => rangeRef.current, []);

  return { selection: text, clear, savedRange };
}
