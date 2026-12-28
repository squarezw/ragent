import { useWorkspace } from "@/app/components/WorkspaceProvider";
import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "@/lib/axios";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { appSelectionKey, chooseTenantApp } from "@/lib/tenantDefaultApp";

interface App {
  id: number;
  name: string;
  description: string;
  dataset_ids: string[];
  is_default?: boolean;
  owner_tenant_id?: number | null;
  status?: string;
  visibility?: string;
  app_type?: string;
  platform?: string;
}

interface Dataset {
  owner_tenant_id?: number | null;
  visibility?: string;
  id: string;
  name: string;
}

const emptyApps: App[] = [];
const emptyDatasets: Dataset[] = [];

export function useAppDatasets() {
  const { user } = useCurrentUser();
  const workspace = useWorkspace();
  const operationTenantId = workspace.enabled ? workspace.tenant?.id : user?.tenant_id;
  const key = user?.id ? appSelectionKey(user.id, operationTenantId) : "";
  const optionalKey = key ? `${key}:optional_datasets` : "";
  const [appState, setAppState] = useState<{ key: string; items: App[] }>({ key: "", items: [] });
  const apps = appState.key === key ? appState.items : emptyApps;
  const [appsLoading, setAppsLoading] = useState(false);
  const [datasetState, setDatasetState] = useState<{ key: string; items: Dataset[] }>({
    key: "",
    items: [],
  });
  const allDatasets = datasetState.key === key ? datasetState.items : emptyDatasets;
  const [selection, setSelection] = useState({ key: "", id: "" });
  const selectedAppId = selection.key === key ? selection.id : "";
  // null follows the employee; an explicit empty array means no knowledge search.
  const [override, setOverride] = useState<{ key: string; ids: string[] | null } | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const selectionKey = (id: string | null) => JSON.stringify([key, selectedAppId, id]);
  const viewKey = selectionKey(session);

  useEffect(() => {
    let active = true;
    setAppState({ key: "", items: [] });
    setSelection({ key: "", id: "" });
    setOverride(null);
    setSession(null);
    if (!key) {
      setAppsLoading(false);
      return;
    }
    setAppsLoading(true);
    const load = async () => {
      try {
        const response = await axios.get("/api/apps/simple");
        if (!active) return;
        const items: App[] = response.data.items || [];
        const previous = localStorage.getItem(key);
        const id = chooseTenantApp(items, previous, operationTenantId);
        if (previous && previous !== id) localStorage.removeItem(optionalKey);
        setAppState({ key, items });
        setSelection({ key, id });

        if (id) localStorage.setItem(key, id);
        else localStorage.removeItem(key);
      } catch (error) {
        if (!active) return;
        console.error("Load apps failed:", error);
        setAppState({ key, items: [] });
        setSelection({ key, id: "" });
      } finally {
        if (active) setAppsLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [key, operationTenantId, optionalKey]);

  useEffect(() => {
    let active = true;
    setDatasetState({ key: "", items: [] });

    if (!key) return;
    const load = async () => {
      try {
        const response = await axios.get("/api/datasets");
        if (!active) return;
        const items: Dataset[] = response.data || [];
        setDatasetState({ key, items });
      } catch (error) {
        if (active) {
          console.error("Load datasets failed:", error);
          setDatasetState({ key, items: [] });
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [key]);

  // Selected app
  const selectedApp = apps.find((app) => app.id.toString() === selectedAppId);

  const catalog = useMemo(() => new Map(allDatasets.map((ds) => [ds.id, ds])), [allDatasets]);
  const defaults = useMemo(
    () => new Set((selectedApp?.dataset_ids ?? []).filter((id) => catalog.has(id))),
    [selectedApp, catalog]
  );
  // Bindings supply defaults. Manual additions come from the authorized tenant catalog.
  const available = useMemo(() => {
    if (
      selectedApp?.visibility !== "public" ||
      selectedApp.status !== "published" ||
      !selectedApp.dataset_ids?.length
    )
      return catalog;
    return new Map(
      [...catalog].filter(
        ([id, ds]) =>
          (operationTenantId != null && Number(ds.owner_tenant_id) === Number(operationTenantId)) ||
          (defaults.has(id) && ds.visibility === "public")
      )
    );
  }, [catalog, defaults, operationTenantId, selectedApp]);
  const saved = useMemo(() => {
    if (!key || selection.key !== key || datasetState.key !== key) return null;
    try {
      const raw = session ? sessionStorage.getItem(viewKey) : localStorage.getItem(optionalKey);
      const ids: unknown = raw && JSON.parse(raw);
      // The previous picker stored [] for "use defaults".
      if (!Array.isArray(ids) || (!session && !ids.length)) return null;
      const permitted = ids.filter(
        (id): id is string => typeof id === "string" && available.has(id)
      );
      return !session && !permitted.length ? null : permitted;
    } catch {
      return null;
    }
  }, [key, session, viewKey, optionalKey, selection.key, datasetState.key, available]);
  const manual = override?.key === viewKey ? override.ids : saved;
  const selectedDatasetIds = useMemo(
    () => [...new Set(manual ?? defaults)].filter((id) => available.has(id)),
    [manual, defaults, available]
  );
  const selectedDatasets = useMemo(
    () => selectedDatasetIds.map((id) => available.get(id)!),
    [selectedDatasetIds, available]
  );
  function updateSelection(ids: string[] | null, target = session) {
    if (!key) return;
    const targetKey = selectionKey(target);
    setOverride({ key: targetKey, ids });
    try {
      localStorage.removeItem(optionalKey);
      if (target) {
        if (ids === null) sessionStorage.removeItem(targetKey);
        else sessionStorage.setItem(targetKey, JSON.stringify(ids));
      }
    } catch {
      // Keep the in-memory selection even if browser storage is disabled.
    }
  }
  function setDatasetSession(id: string | null, carry = false) {
    if (carry && id && manual !== null) updateSelection(selectedDatasetIds, id);
    else if (id !== session || !id) setOverride(null);
    setSession(id);
  }
  const handleAppSelect = useCallback(
    (appId: string) => {
      if (!key || (appId && !apps.some((app) => String(app.id) === appId))) return;
      if (appId !== selectedAppId) {
        setOverride(null);
        localStorage.removeItem(optionalKey);
      }
      setSelection({ key, id: appId });
      if (appId) localStorage.setItem(key, appId);
      else localStorage.removeItem(key);
    },
    [key, optionalKey, apps, selectedAppId]
  );
  function handleDatasetToggle(id: string) {
    if (!available.has(id)) return;
    const ids = new Set(selectedDatasetIds);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    updateSelection([...ids]);
  }

  return {
    apps,
    appsLoading,
    selectedAppId,
    selectedDatasetIds,
    selectedDatasets,
    datasetOverride: manual === null ? undefined : selectedDatasetIds,
    defaultDatasetIds: defaults,
    availableDatasets: available,
    datasetsReady: !!key && datasetState.key === key && selection.key === key,
    setDatasetSession,
    handleAppSelect,
    handleDatasetToggle,
    handleClearDatasets: () => updateSelection([]),
    handleRestoreDatasets: () => updateSelection(null),
    operationTenantId,
  };
}
