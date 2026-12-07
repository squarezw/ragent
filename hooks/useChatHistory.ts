import { useEffect, useRef, useState } from "react";
import useSWRInfinite from "swr/infinite";
import axios from "@/lib/axios";
import { sidebarActivity, sidebarRows, type SidebarRun, type SidebarSession } from "@/lib/chatSidebarOrder";

export type ChatHistorySummary = SidebarSession;

interface HistoryPage {
  history: ChatHistorySummary[];
  nextCursor: string | null;
}

type PageKey = readonly [string, number, number, string | null];

export function useChatHistory(actorId: number, tenantId: number, selected: string | null) {
  const { data, error, size, setSize, mutate, isValidating } = useSWRInfinite<HistoryPage>(
    (index: number, previous: HistoryPage | null): PageKey | null => {
      if (index > 0 && !previous?.nextCursor) return null;
      return ["/api/chat/session/history", actorId, tenantId, previous?.nextCursor ?? null];
    },
    async ([url, , , cursor]: PageKey) => {
      const params = cursor ? { limit: 10, cursor } : { limit: 5 };
      return (await axios.get<HistoryPage>(url, { params, suppressErrorToast: true })).data;
    },
    { revalidateFirstPage: false, revalidateOnMount: true, revalidateOnFocus: false }
  );

  const previous = useRef<ChatHistorySummary[]>([]);
  const selection = useRef(selected);
  selection.current = selected;
  const [activity, setActivity] = useState<ChatHistorySummary[]>();
  const [unread, setUnread] = useState<ChatHistorySummary[]>([]);
  const [activityError, setActivityError] = useState(false);
  const watch = useRef(new Set<string>());
  const readRuns = useRef(new Set<string>());
  const storageKey = `ragent:chat-sidebar:${actorId}:${tenantId}`;
  const retryActivity = useRef<() => void>(() => {});

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}");
      watch.current = new Set((saved.watch ?? []).filter((id: unknown) => typeof id === "string"));
      setUnread((saved.unread ?? []).filter((row: ChatHistorySummary) =>
        Number.isInteger(row?.id) && typeof row.summary === "string" && String(row.id) !== selection.current));
    } catch { /* Tab storage is optional. */ }
    let disposed = false;
    let pending = false;
    let again = false;
    const refreshActivity = async () => {
      if (disposed || document.hidden) return;
      if (pending) { again = true; return; }
      pending = true;
      const submitted = [...watch.current];
      try {
        const { data } = await axios.get<{ activity: SidebarRun[] }>(
          "/api/chat/session/history", {
            params: { activity: 1, watch: submitted.join(",") },
            headers: { "X-Workspace-Tenant-ID": tenantId }, suppressErrorToast: true,
          });
        if (disposed) return;
        const { active, completed } = sidebarActivity(data.activity, selection.current, readRuns.current);
        for (const id of submitted) watch.current.delete(id);
        for (const run of data.activity) if (run.status !== "completed") watch.current.add(run.run_id);
        for (const id of submitted) if (!watch.current.has(id)) readRuns.current.delete(id);
        setActivity(active);
        setActivityError(false);
        if (completed.size) setUnread(old => [
          ...old.filter(row => !completed.has(row.id)), ...completed.values(),
        ]);
      } catch {
        if (!disposed) setActivityError(true);
      } finally {
        pending = false;
        if (again && !disposed) {
          again = false;
          void refreshActivity();
        }
      }
    };
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ runId?: string; sessionId?: string; status?: string }>).detail;
      if (detail?.runId) {
        watch.current.add(detail.runId);
        if (detail.status === "completed" && String(detail.sessionId) === selection.current)
          readRuns.current.add(detail.runId);
      }
      void refreshActivity();
      if (!document.hidden) void mutate();
    };
    retryActivity.current = refreshActivity;
    void refreshActivity();
    window.addEventListener("ragent:chat-history-refresh", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setInterval(refreshActivity, 5000);
    return () => {
      disposed = true;
      window.removeEventListener("ragent:chat-history-refresh", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(timer);
    };
  }, [mutate, storageKey, tenantId]);

  useEffect(() => {
    if (selected) setUnread(rows =>
      rows.some(row => String(row.id) === selected) ? rows.filter(row => String(row.id) !== selected) : rows);
  }, [selected]);
  useEffect(() => {
    // Wait for the first successful snapshot before replacing tab storage on mount.
    if (activity) {
      try { sessionStorage.setItem(storageKey, JSON.stringify({ watch: [...watch.current], unread })); }
      catch { /* Tab storage is optional. */ }
    }
  }, [activity, unread, storageKey]);

  const recent = (data ?? []).flatMap(page => page.history);
  const headIds = new Set(data?.[0]?.history.map(row => row.id));
  const history = data ? sidebarRows(previous.current, recent, headIds, activity, unread, selected) : [];
  useEffect(() => { previous.current = history; });
  return {
    history,
    unreadIds: new Set(unread.map(row => row.id)),
    error: error || activityError,
    loading: !data && !error,
    loadingMore: isValidating && size > (data?.length ?? 0),
    hasMore: Boolean(data?.at(-1)?.nextCursor),
    retry: () => { void mutate(); retryActivity.current(); },
    more: () => void setSize(size + 1),
  };
}
