"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import axios from "@/lib/axios";
import { Button } from "@/components/ui/button";

interface Connection {
  id: string;
  client_name: string;
  client_id: string;
  workspace_id: number;
  workspace_name?: string;
  created_at: string | null;
  scopes: string[];
}

export function McpConnections() {
  const t = useTranslations("settings");
  const locale = useLocale();
  const [rows, setRows] = useState<Connection[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const version = useRef(0);
  const load = useCallback(async () => {
    const current = ++version.current;
    setStatus("loading");
    try {
      const { data } = await axios.get<{connections: Connection[]}>("/api/user/mcp-connections");
      if (version.current !== current) return;
      setRows(data.connections);
      setStatus("ready");
    } catch {
      if (version.current === current) setStatus("error");
    }
  }, []);
  useEffect(() => {
    void load();
    return () => { version.current++; };
  }, [load]);

  async function revoke(row: Connection) {
    if (!window.confirm(t("mcpConfirmRevoke", {name: row.client_name || row.client_id}))) return;
    setPending(row.id);
    setFailed(false);
    try {
      await axios.delete("/api/user/mcp-connections/" + encodeURIComponent(row.id));
      setRows(items => items.filter(item => item.id !== row.id));
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  }
  const labels: Record<string, string> = {"mcp:employees": t("mcpScopeEmployees"), "mcp:ask": t("mcpScopeAsk"),
    "mcp:runs": t("mcpScopeRuns"), "mcp:cancel": t("mcpScopeCancel"), "offline_access": t("mcpScopeOffline")};
  return <section className="space-y-2 border-t pt-4">
    <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">{t("mcpConnections")}</h3>
      <Button type="button" size="sm" variant="ghost" disabled={status === "loading" || !!pending} onClick={load}>{t("mcpRefresh")}</Button></div>
    {status !== "ready" ? <p role="status">{status === "loading" ? t("mcpLoading") : t("mcpLoadError")}</p> :
      rows.length === 0 ? <p className="text-sm text-muted-foreground">{t("mcpEmpty")}</p> :
      <ul className="divide-y">{rows.map(row => <li key={row.id} className="flex items-center justify-between gap-3 py-2">
        <div className="min-w-0"><p className="break-words font-medium">{row.client_name || row.client_id}</p>
          <p className="text-sm text-muted-foreground">{t("mcpWorkspace", {name: row.workspace_name || String(row.workspace_id)})}{row.created_at && " · " + new Date(row.created_at).toLocaleString(locale)}</p>
          <p className="text-sm text-muted-foreground">{row.scopes.map(scope => labels[scope] ?? scope).join(" · ")}</p></div>
        <Button type="button" variant="outline" size="sm" disabled={!!pending} onClick={() => revoke(row)}>{t("mcpRevoke")}</Button>
      </li>)}</ul>}
    {failed && <p role="alert" className="text-sm text-destructive">{t("mcpRevokeError")}</p>}
  </section>;
}
