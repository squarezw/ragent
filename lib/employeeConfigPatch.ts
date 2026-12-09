export interface EmployeeConfig {
  visibility: string;
  owner_dept_id: number | null;
  app_type: string;
  platform: string;
  ai_model: string;
  email: string;
  is_default: boolean;
  settings: Record<string, any>;
}

export function configChanges(original: EmployeeConfig, draft: EmployeeConfig, canEdit: boolean, canSetDefault: boolean) {
  const patch: Record<string, unknown> = {};
  if (canSetDefault && original.is_default !== draft.is_default) patch.is_default = draft.is_default;
  if (!canEdit) return patch;

  for (const key of ["visibility", "app_type", "platform", "email"] as const) {
    if (original[key] !== draft[key]) patch[key] = draft[key];
  }
  if (draft.app_type === "Chat" && original.ai_model !== draft.ai_model) patch.ai_model = draft.ai_model;
  if (draft.visibility === "dept" && (original.visibility !== "dept" || original.owner_dept_id !== draft.owner_dept_id)) {
    patch.owner_dept_id = draft.owner_dept_id;
  }
  return patch;
}

// Merge edited channel fields into current settings. Skill, knowledge and workflow editors share this object.
export function changedSettings(original: EmployeeConfig, draft: EmployeeConfig, current: Record<string, any>) {
  const settings = { ...current };
  let changed = false;
  if (draft.settings.view_key !== original.settings.view_key) {
    if (draft.app_type === "Custom") settings.view_key = draft.settings.view_key;
    else delete settings.view_key;
    changed = true;
  }
  if (draft.platform === "Wechat") {
    for (const key of ["agent_id", "reply_type"]) {
      const value = draft.settings.wechat?.[key];
      if (value !== original.settings.wechat?.[key]) {
        settings.wechat = { ...settings.wechat, [key]: value };
        changed = true;
      }
    }
  }
  return changed ? settings : undefined;
}
