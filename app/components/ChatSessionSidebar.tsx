"use client";

import { createContext, useContext, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { SidebarMenuSub, SidebarMenuSubItem, useSidebar } from "@/components/ui/sidebar";
import { useChatHistory } from "@/hooks/useChatHistory";
import styles from "./ChatSessionSidebar.module.css";

const HistoryContext = createContext<(ReturnType<typeof useChatHistory> & {
  selected: string | null;
  setSelected: (sessionId: string) => void;
}) | null>(null);

// Keep the subscription alive while the mobile navigation sheet is closed.
export function ChatHistoryProvider({ actorId, tenantId, children }: {
  actorId: number; tenantId: number; children: ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  const state = useChatHistory(actorId, tenantId, selected);

  useEffect(() => {
    const fromLocation = () => setSelected(new URLSearchParams(window.location.search).get("session_id"));
    const onSession = (event: Event) => setSelected((event as CustomEvent<{ sessionId: string | null }>).detail.sessionId);
    fromLocation();
    window.addEventListener("ragent:chat-session-changed", onSession);
    window.addEventListener("popstate", fromLocation);
    return () => {
      window.removeEventListener("ragent:chat-session-changed", onSession);
      window.removeEventListener("popstate", fromLocation);
    };
  }, []);

  return <HistoryContext.Provider value={{ ...state, selected, setSelected }}>{children}</HistoryContext.Provider>;
}

function observeTitle(clip: HTMLSpanElement | null) {
  const title = clip?.firstElementChild;
  if (!clip || !(title instanceof HTMLElement)) return;
  const measure = () => {
    const distance = Math.max(0, title.scrollWidth - clip.clientWidth);
    clip.dataset.overflow = String(distance > 0);
    clip.style.setProperty("--travel", `-${distance}px`);
    clip.style.setProperty("--duration", `${Math.max(2, distance / 40)}s`);
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(clip);
  observer.observe(title);
  return () => observer.disconnect();
}

export default function ChatSessionSidebar() {
  const t = useTranslations("chat");
  const { setOpenMobile } = useSidebar();
  const state = useContext(HistoryContext);
  if (!state) return null;
  const { history, unreadIds, error, loading, loadingMore, hasMore, more, retry, selected, setSelected } = state;

  const navigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (selected !== id) {
      if (!window.dispatchEvent(new Event("ragent:before-chat-navigation", { cancelable: true }))) return;
      window.history.pushState(null, "", event.currentTarget.href);
      setSelected(id);
      window.dispatchEvent(new Event("ragent:chat-navigate"));
    }
    setOpenMobile(false);
  };

  return (
    <SidebarMenuSub aria-label={t("historyRecords")} className="mr-0 px-1">
      {history.map(item => {
        const id = String(item.id);
        return (
          <SidebarMenuSubItem key={id}>
            <a
              href={`/chat?session_id=${encodeURIComponent(id)}`}
              className={styles.row}
              aria-current={selected === id ? "page" : undefined}
              onClick={event => navigate(event, id)}
              data-completed={!item.running}
              title={item.summary}
            >
              <span className={styles.clip} ref={observeTitle}>
                <span data-session-title className={styles.title}>{item.summary || t("newConversation")}</span>
              </span>
              {item.running && (
                <LoaderCircle className={styles.running} size={14} role="img"
                  aria-hidden={false} aria-label={t("sessionRunning")} />
              )}
              {!item.running && selected !== id && unreadIds.has(item.id) && (
                <span className={styles.unread} role="img" aria-label={t("sessionUnread")} />
              )}
            </a>
          </SidebarMenuSubItem>
        );
      })}
      {error ? (
        <SidebarMenuSubItem className="px-2 py-1 text-xs text-muted-foreground">
          <span role="status">{t("loadHistoryFailed")}</span>{" "}
          <button type="button" className="underline" onClick={retry}>{t("retryHistory")}</button>
        </SidebarMenuSubItem>
      ) : (loading || !history.length) ? (
        <SidebarMenuSubItem role="status" className="px-2 py-1 text-xs text-muted-foreground">
          {t(loading ? "loadingHistory" : "noHistory")}
        </SidebarMenuSubItem>
      ) : hasMore ? (
        <SidebarMenuSubItem>
          <button type="button" disabled={loadingMore} className="rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={more}>
            {t(loadingMore ? "loadingHistory" : "moreHistory")}
          </button>
        </SidebarMenuSubItem>
      ) : null}
    </SidebarMenuSub>
  );
}
