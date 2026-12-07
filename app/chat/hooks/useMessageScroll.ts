import { useCallback, useRef, useState } from "react";

// A missing bookmark means follow the latest reply. Numeric bookmarks represent
// readers who deliberately scrolled up, including readers at the very top (0).
export function useMessageScroll(bookmarkKey: string | null) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const appliedTop = useRef(0);
  const pendingTop = useRef<number | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

  const scrollToBottom = useCallback(() => {
    pendingTop.current = null;
    following.current = true;
    setShowJumpToLatest(false);
    const container = containerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
      appliedTop.current = container.scrollTop;
    }
  }, []);

  const messagesContainerRef = useCallback((container: HTMLDivElement | null) => {
    if (!container) return;
    containerRef.current = container;
    let top: number | null = null;
    try {
      const value = bookmarkKey ? sessionStorage.getItem(bookmarkKey) : null;
      if (value !== null && Number.isFinite(Number(value)) && Number(value) >= 0) top = Number(value);
    } catch { /* Tab storage can be unavailable. */ }

    following.current = top === null;
    pendingTop.current = top;
    setShowJumpToLatest(!following.current);
    const applyPosition = () => {
      if (following.current) {
        container.scrollTop = container.scrollHeight;
        appliedTop.current = container.scrollTop;
      } else if (pendingTop.current !== null) {
        // History can mount before the live answer has finished rendering.
        container.scrollTop = pendingTop.current;
        appliedTop.current = container.scrollTop;
        if (Math.abs(appliedTop.current - pendingTop.current) < 1) pendingTop.current = null;
      }
    };
    applyPosition();
    const readPosition = () => {
      if ((following.current || pendingTop.current !== null) && Math.abs(container.scrollTop - appliedTop.current) < 1) return;
      pendingTop.current = null;
      following.current = container.scrollHeight - container.scrollTop - container.clientHeight <= 50;
      top = following.current ? null : container.scrollTop;
      setShowJumpToLatest(!following.current);
    };
    container.addEventListener("scroll", readPosition, { passive: true });
    // Also follow layout changes from images, tools and the growing composer.
    const observer = new ResizeObserver(applyPosition);
    observer.observe(container);
    if (container.firstElementChild) observer.observe(container.firstElementChild);

    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", readPosition);
      containerRef.current = null;
      if (!bookmarkKey) return;
      try {
        if (following.current || top === null) sessionStorage.removeItem(bookmarkKey);
        else sessionStorage.setItem(bookmarkKey, String(top));
      } catch { /* Tab storage can be unavailable. */ }
    };
  }, [bookmarkKey]);

  return { messagesContainerRef, messagesEndRef, scrollToBottom, showJumpToLatest };
}
