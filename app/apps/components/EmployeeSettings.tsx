"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useWorkspace } from "@/app/components/WorkspaceProvider";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useTenantModelCatalog } from "@/hooks/useTenantModelCatalog";
import { modelCatalogAccess } from "@/lib/tenantModels";
import { checkSuperAdmin } from "@/lib/clientPermissions";
import { DEFAULT_LLM_MODEL_CODE } from "@/lib/llmModels";
import { isTenantDefaultCandidate } from "@/lib/tenantDefaultApp";
import { presentationModeLabel } from "@/lib/appTrigger";
import axios from "@/lib/axios";
import { configChanges, changedSettings, type EmployeeConfig } from "@/lib/employeeConfigPatch";

interface ConfigApp {
  id: number;
  owner_tenant_id?: number | null;
  owner_dept_id?: number | null;
  visibility?: string;
  status?: string;
  is_default?: boolean;
  settings?: Record<string, any>;
  app_type: string;
  platform: string;
  ai_model: string;
  email?: string | null;
}
interface Props {
  app: ConfigApp;
  editable: boolean;
  canSetDefault: boolean;
  onSaved: () => Promise<void>;
}
const visibilities = ["private", "dept", "tenant", "public"] as const;

function originalConfig(app: ConfigApp): EmployeeConfig {
  return {
    visibility: app.visibility ?? "private", owner_dept_id: app.owner_dept_id ?? null,
    app_type: app.app_type, platform: app.platform, ai_model: app.ai_model,
    email: app.email ?? "", is_default: !!app.is_default, settings: app.settings ?? {},
  };
}

export default function EmployeeSettings(props: Props) {
  const { app, editable, canSetDefault } = props;
  const t = useTranslations("apps");
  const tc = useTranslations("common");
  const [editing, setEditing] = useState(false);
  const visibility = visibilities.find(value => value === app.visibility) ?? "private";
  return <Card id="employee-settings" className="scroll-mt-4">
    <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
      <CardTitle className="text-base">{t("employeeSettings")}</CardTitle>
      {(editable || canSetDefault) && !editing &&
        <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil className="mr-1 h-3.5 w-3.5" />{tc("edit")}</Button>}
    </CardHeader>
    <CardContent>
      {editing && (editable || canSetDefault) ? <SettingsForm {...props} onClose={() => setEditing(false)} /> :
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {[
            [t("visibilityLabel"), t(`visibilityOptions.${visibility}`)],
            ...(visibility === "dept" ? [[t("visibleDepartment"), app.owner_dept_id ? `#${app.owner_dept_id}` : "—"]] : []),
            [t("appType"), presentationModeLabel(app.app_type, t)], [t("platform"), app.platform],
            ...(app.app_type === "Chat" ? [[t("aiModel"), app.ai_model]] : [[t("customView"), app.settings?.view_key]]),
            ...(app.platform === "Wechat" ? [[t("wechatApp"), app.settings?.wechat?.agent_id], [t("replyType"), app.settings?.wechat?.reply_type]] : []),
            [t("email"), app.email], ...(app.is_default ? [[t("setAsDefault"), t("default")]] : []),
          ].map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="break-words">{value || "—"}</dd></div>)}
        </dl>}
    </CardContent>
  </Card>;
}

function SettingsForm({ app, editable, canSetDefault, onSaved, onClose }: Props & { onClose: () => void }) {
  const t = useTranslations("apps");
  const tc = useTranslations("common");
  const tw = useTranslations("navigation");
  const { user } = useCurrentUser();
  const workspace = useWorkspace();
  const [original] = useState(() => originalConfig(app));
  const [formData, setFormData] = useState(original);
  const defaultCandidate = isTenantDefaultCandidate({ ...app, ...formData });
  const modelOwnerTenantId = app.owner_tenant_id;
  const modelAccess = modelCatalogAccess(workspace.enabled ? workspace.tenant?.id : user?.tenant_id, checkSuperAdmin(user), modelOwnerTenantId);
  const llmModels = useTenantModelCatalog(modelAccess.tenantId, modelAccess.includeCustom);
  const [departmentOptions, setDepartmentOptions] = useState<{ tenantId: number | null; items: {id: number; name: string}[]; status: "loading" | "ready" | "error" }>({ tenantId: null, items: [], status: "loading" });
  const [wechatAgents, setWechatAgents] = useState<{agentid: number; name: string}[]>([]);
  const [loadingWechatAgents, setLoadingWechatAgents] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!editable || formData.visibility !== "dept" || !modelOwnerTenantId) return;
    let active = true;
    setDepartmentOptions({ tenantId: modelOwnerTenantId, items: [], status: "loading" });
    axios.get(`/api/organization/depts?tenant_id=${modelOwnerTenantId}`).then(({ data }) => {
      if (active) setDepartmentOptions({ tenantId: modelOwnerTenantId, items: (data.depts || []).filter((dept: {tenant_id: number}) => Number(dept.tenant_id) === modelOwnerTenantId), status: "ready" });
    }).catch(() => { if (active) setDepartmentOptions({ tenantId: modelOwnerTenantId, items: [], status: "error" }); });
    return () => { active = false; };
  }, [editable, formData.visibility, modelOwnerTenantId]);

  useEffect(() => {
    if (!editable || formData.platform !== "Wechat") return;
    let active = true;
    setLoadingWechatAgents(true);
    axios.get("/api/v1/wechat/agents").then(({ data }) => {
      if (active) setWechatAgents(data.agents || []);
    }).catch(() => { if (active) toast.error(t("operationFailed")); })
      .finally(() => { if (active) setLoadingWechatAgents(false); });
    return () => { active = false; };
  }, [editable, formData.platform, t]);

  const patch = configChanges(original, formData, editable, canSetDefault);
  const settingsChanged = editable && !!changedSettings(original, formData, original.settings);
  async function save() {
    if (busy.current || (!editable && !canSetDefault)) return;
    if ("owner_dept_id" in patch && (formData.owner_dept_id == null || departmentOptions.tenantId !== modelOwnerTenantId || departmentOptions.status !== "ready" || !departmentOptions.items.some(dept => dept.id === formData.owner_dept_id))) {
      toast.error(t("departmentRequired")); return;
    }
    if ("ai_model" in patch && formData.ai_model.startsWith("custom-") && (!modelAccess.includeCustom || !llmModels.some(model => model.code === formData.ai_model))) {
      toast.error(t("modelUnavailable")); return;
    }
    if (patch.is_default && !defaultCandidate) { toast.error(t("defaultUnavailable")); return; }
    busy.current = true;
    setSaving(true);
    try {
      const endpoint = `/api/v1/apps/${app.id}`;
      const payload = { ...patch };
      if (settingsChanged) {
        const { data } = await axios.get(endpoint);
        payload.settings = changedSettings(original, formData, data.settings || {});
      }
      if (Object.keys(payload).length) await axios.put(endpoint, payload);
      await onSaved();
      onClose();
      toast.success(t("appUpdated"));
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : t("operationFailed"));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <fieldset disabled={saving} className="space-y-4">
      {editable && <div className="space-y-2">
        <Label>{t("visibilityLabel")}</Label>
        <Select value={formData.visibility} onValueChange={(visibility) => setFormData({ ...formData, visibility })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {visibilities.map((value) => <SelectItem key={value} value={value}>{t(`visibilityOptions.${value}`)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>}
      {editable && formData.visibility === "dept" && <div className="space-y-2">
        <Label htmlFor="visible-department">{t("visibleDepartment")} *</Label>
        <Select
          value={formData.owner_dept_id ? String(formData.owner_dept_id) : ""}
          onValueChange={(value) => setFormData({ ...formData, owner_dept_id: Number(value) })}
          disabled={departmentOptions.tenantId !== modelOwnerTenantId || departmentOptions.status !== "ready"}
        >
          <SelectTrigger id="visible-department"><SelectValue placeholder={t("selectDepartment")} /></SelectTrigger>
          <SelectContent>
            {departmentOptions.tenantId === modelOwnerTenantId && departmentOptions.items.map(dept =>
              <SelectItem key={dept.id} value={String(dept.id)}>{dept.name}</SelectItem>
            )}
          </SelectContent>
        </Select>
        {departmentOptions.status === "loading" ?
          <p className="text-sm text-muted-foreground">{t("departmentsLoading")}</p> :
          departmentOptions.status === "error" ?
          <p className="text-sm text-destructive">{t("departmentsLoadFailed")}</p> :
          departmentOptions.items.length === 0 ?
          <p className="text-sm text-muted-foreground">{t("departmentsEmpty")}</p> : null}
      </div>}
      {canSetDefault && <div className="space-y-3 p-4 rounded-lg border bg-muted/30">
        <div className="flex items-center space-x-2">
          <Checkbox
            id="is_default"
            disabled={!defaultCandidate && !formData.is_default}
            checked={formData.is_default || false}
            onCheckedChange={(checked) =>
              setFormData({ ...formData, is_default: checked === true })
            }
          />
          <Label
            htmlFor="is_default"
            className="text-sm font-semibold leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 cursor-pointer"
          >
            {t("setAsDefault")}
          </Label>
        </div>
        <p className="text-xs text-muted-foreground ml-6">{t("setAsDefaultDesc")}</p>
        {!defaultCandidate && <p className="text-xs text-muted-foreground ml-6">{t("defaultUnavailable")}</p>}
      </div>}

      {editable && <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-2">
          <Label className="text-sm font-semibold">{t("appType")}</Label>
          <Select
            value={formData.app_type}
            onValueChange={(value: any) => {
              const newSettings = { ...formData.settings };
              if (value !== "Custom") {
                delete newSettings.view_key;
              }
              setFormData({
                ...formData,
                app_type: value,
                settings: newSettings,
              });
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Chat">{t("chatType")}</SelectItem>
              <SelectItem value="Custom">{t("customType")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-sm font-semibold">{t("platform")}</Label>
          <Select
            value={formData.platform}
            onValueChange={(value: any) => setFormData({ ...formData, platform: value })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Web">Web</SelectItem>
              <SelectItem value="Wechat">{t("wechat")}</SelectItem>
              <SelectItem value="Plugin">{t("pluginPlatform")}</SelectItem>
              <SelectItem value="Feishu">{t("feishu")}</SelectItem>
              <SelectItem value="iOS">iOS</SelectItem>
              <SelectItem value="Android">Android</SelectItem>
              <SelectItem value="Harmony">{t("harmony")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {formData.app_type === "Chat" && (
          <div className="space-y-2">
            <Label className="text-sm font-semibold">{t("aiModel")}</Label>
            <Select
              value={formData.ai_model}
              onValueChange={(value) => setFormData({ ...formData, ai_model: value })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {formData.ai_model.startsWith("custom-") && !llmModels.some(model => model.code === formData.ai_model) && <SelectItem disabled value={formData.ai_model}>{t("modelUnavailable")}</SelectItem>}
                {llmModels.length === 0 ? (
                  <SelectItem value={DEFAULT_LLM_MODEL_CODE}>
                    DeepSeek Flash
                  </SelectItem>
                ) : (
                  llmModels.map((m) => (
                    <SelectItem key={m.code} value={m.code}>
                      {m.display_name}{workspace.enabled && m.platform_provided ? ` · ${tw("platformProvided")}` : ""}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Custom 应用：选择要渲染的自定义视图（选项来自前端注册表，写死） */}
      {formData.app_type === "Custom" && (
        <div className="space-y-2 p-4 rounded-lg border bg-muted/30">
          <Label className="text-sm font-semibold">{t("customView")}</Label>
          <Select
            value={formData.settings?.view_key || ""}
            onValueChange={(value) =>
              setFormData({
                ...formData,
                settings: { ...formData.settings, view_key: value },
              })
            }
          >
            <SelectTrigger>
              <SelectValue placeholder={t("customViewPlaceholder")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="observe-dashboard">{t("viewObserveDashboard")}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">{t("customViewHelp")}</p>
        </div>
      )}

      {/* 微信应用选择（仅当平台为微信时显示） */}
      {formData.platform === "Wechat" && (
        <div className="grid grid-cols-2 gap-4 p-4 rounded-lg border bg-muted/30">
          <div className="space-y-2">
            <Label className="text-sm font-semibold">{t("wechatApp")}</Label>
            {loadingWechatAgents ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{t("loadingWechatApps")}</span>
              </div>
            ) : (
              <Select
                value={formData.settings?.wechat?.agent_id?.toString() || ""}
                onValueChange={(value) => {
                  setFormData({
                    ...formData,
                    settings: {
                      ...formData.settings,
                      wechat: {
                        ...formData.settings?.wechat,
                        agent_id: value,
                      },
                    },
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("wechatAppPlaceholder")} />
                </SelectTrigger>
                <SelectContent>
                  {wechatAgents.map((agent) => (
                    <SelectItem key={agent.agentid} value={agent.agentid.toString()}>
                      {agent.name} (ID: {agent.agentid})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {wechatAgents.length === 0 && !loadingWechatAgents && (
              <p className="text-xs text-muted-foreground">{t("noWechatApps")}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-semibold">{t("replyType")}</Label>
            <Select
              value={formData.settings?.wechat?.reply_type || ""}
              onValueChange={(value) => {
                setFormData({
                  ...formData,
                  settings: {
                    ...formData.settings,
                    wechat: {
                      ...formData.settings?.wechat,
                      reply_type: value,
                    },
                  },
                });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("replyTypePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="text">{t("textMessage")}</SelectItem>
                <SelectItem value="mpnews">{t("mpnewsMessage")}</SelectItem>
                <SelectItem value="markdown">{t("markdownMessage")}</SelectItem>
                <SelectItem value="file">{t("fileMessage")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="email" className="text-sm font-semibold">
          {t("email")}
        </Label>
        <Input
          id="email"
          type="email"
          value={formData.email || ""}
          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
          placeholder={t("emailPlaceholder")}
          className="h-10"
        />
      </div>

      </>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>{tc("cancel")}</Button>
        <Button type="submit" disabled={saving || (!Object.keys(patch).length && !settingsChanged)}>{tc("save")}</Button>
      </div>
    </fieldset>
  </form>;
}
