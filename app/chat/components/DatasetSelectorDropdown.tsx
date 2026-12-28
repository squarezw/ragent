"use client";

import React, { useMemo } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, Database, Building2, Users, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuPortal,
} from "@/components/ui/dropdown-menu";

interface DatasetSelectorDropdownProps {
  selectedDatasets: { id: string; name: string }[];
  defaultDatasetIds: Set<string>;
  availableDatasets: Map<string, { id: string; name: string }>;
  hasOverride: boolean;
  onRestoreDatasets: () => void;
  onDatasetToggle: (datasetId: string) => void;
  onClearDatasets?: () => void;
  /** Tenant the user is currently operating in; other tenants' datasets are hidden. */
  currentTenantId?: number | string | null;
  organizedDatasets: any;
  orgLoading: boolean;
  disabled?: boolean;
  // Keep these props for compatibility but don't use them in this dropdown
  apps?: any[];
  appsLoading?: boolean;
  selectedAppId?: string;
  onAppSelect?: (appId: string) => void;
}

export default function DatasetSelectorDropdown({
  selectedDatasets,
  defaultDatasetIds,
  availableDatasets,
  hasOverride,
  onRestoreDatasets,
  onDatasetToggle,
  onClearDatasets,
  currentTenantId,
  organizedDatasets,
  orgLoading,
  disabled,
}: DatasetSelectorDropdownProps) {
  const t = useTranslations("chat");

  const checked = useMemo(() => new Set(selectedDatasets.map((ds) => ds.id)), [selectedDatasets]);
  const { tenantEntries, extraDefaults } = useMemo(() => {
    const seen = new Set<string>();
    const visible = (ds: { id: string }) => {
      if (!availableDatasets.has(ds.id)) return false;
      seen.add(ds.id);
      return true;
    };
    const entries = Object.entries(organizedDatasets || {}) as [string, any][];
    const tenantEntries = entries.flatMap(([id, data]) => {
      if (currentTenantId != null && currentTenantId !== "" && String(currentTenantId) !== id)
        return [];
      const datasets = (data.datasets ?? []).filter(visible);
      const departments = Object.entries(data.departments ?? {}).flatMap(
        ([deptId, dept]: [string, any]) => {
          const rows = (dept.datasets ?? []).filter(visible);
          return rows.length ? [{ id: deptId, name: dept.department?.name, rows }] : [];
        }
      );
      return datasets.length || departments.length
        ? [{ id, name: data.tenant?.name, datasets, departments }]
        : [];
    });
    const extraDefaults = [...defaultDatasetIds].filter(
      (id) => !seen.has(id) && availableDatasets.has(id)
    );
    return { tenantEntries, extraDefaults };
  }, [organizedDatasets, currentTenantId, availableDatasets, defaultDatasetIds]);

  const displayLabel =
    selectedDatasets.length === 1
      ? selectedDatasets[0].name
      : selectedDatasets.length
        ? t("selectedKbCount", { count: selectedDatasets.length })
        : t(hasOverride ? "kbOff" : "selectKnowledgeBase");
  const row = (dataset: { id: string; name: string }, summary = false) => (
    <DropdownMenuCheckboxItem
      key={dataset.id}
      checked={checked.has(dataset.id)}
      onSelect={(event) => event.preventDefault()}
      onCheckedChange={() => onDatasetToggle(dataset.id)}
    >
      <span className="min-w-0 break-words">{dataset.name}</span>
      {summary && (
        <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">
          {t(defaultDatasetIds.has(dataset.id) ? "kbEmployeeDefault" : "kbManual")}
        </span>
      )}
    </DropdownMenuCheckboxItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || orgLoading}
          className="h-8 px-3 text-sm gap-1.5 text-muted-foreground hover:text-foreground"
        >
          {orgLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Database className="w-3.5 h-3.5" />
          )}
          <span title={displayLabel} className="max-w-[120px] truncate">
            {displayLabel}
          </span>
          <ChevronDown className="w-3.5 h-3.5 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-72 max-w-[calc(100vw-2rem)] max-h-[min(400px,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <DropdownMenuLabel className="text-xs">{t("kbCurrent")}</DropdownMenuLabel>
          {onClearDatasets && (!hasOverride || checked.size > 0) && (
            <DropdownMenuItem
              className="text-xs text-muted-foreground"
              onSelect={(event) => {
                event.preventDefault();
                onClearDatasets();
              }}
              title={t("clearKnowledgeBase")}
            >
              {t("clearKbShort")}
            </DropdownMenuItem>
          )}
        </div>
        {checked.size ? (
          <div className="max-h-36 overflow-y-auto">
            {selectedDatasets.map((ds) => row(ds, true))}
          </div>
        ) : (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            {t(hasOverride ? "kbOff" : "kbFollowDefault")}
          </p>
        )}
        {hasOverride && (
          <DropdownMenuItem onSelect={onRestoreDatasets} className="text-xs text-primary">
            {t("kbRestore")}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="flex items-center gap-2 text-xs">
          <Database className="h-3 w-3" />
          {t("specifyDatasets")}
        </DropdownMenuLabel>
        {extraDefaults.map((id) => row(availableDatasets.get(id)!))}
        {tenantEntries.map((tenant) => (
          <DropdownMenuSub key={tenant.id}>
            <DropdownMenuSubTrigger className="pl-2">
              <Building2 className="mr-2 h-3.5 w-3.5 text-primary" />
              {tenant.name}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent className="max-h-[300px] max-w-xs overflow-y-auto">
                {tenant.datasets.map((ds: { id: string; name: string }) => row(ds))}
                {tenant.departments.map((dept) => (
                  <DropdownMenuSub key={dept.id}>
                    <DropdownMenuSubTrigger className="pl-2">
                      <Users className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                      {dept.name}
                      <span className="ml-auto pl-2 text-xs text-muted-foreground">
                        ({dept.rows.length})
                      </span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuSubContent className="max-h-[200px] max-w-xs overflow-y-auto">
                        {dept.rows.map((ds: { id: string; name: string }) => row(ds))}
                      </DropdownMenuSubContent>
                    </DropdownMenuPortal>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        ))}
        {!tenantEntries.length && !extraDefaults.length && !orgLoading && (
          <div className="px-2 py-3 text-center text-sm text-muted-foreground">
            {t("noKnowledgeBase")}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
