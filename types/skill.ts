// Skills 架构类型定义（对齐后端 /api/v1/skills 契约）

import type { ReviewStatus } from "@/lib/reviewStatus";

export type SkillVisibility = "private" | "dept" | "tenant" | "public";

/** P5 审核状态（draft/pending_review/rejected/published），is_active 独立管启停 */
export type SkillStatus = ReviewStatus;

export interface SkillRequires {
  tools?: string[];
}

export interface SkillInsights {
  total_calls: number;
  trend: { date: string; count: number }[];
  apps: { id: number; name: string }[];
  hidden_app_count: number;
  is_favorite: boolean;
}

export interface Skill {
  is_favorite?: boolean;
  total_calls?: number;
  /** Server-authoritative creator/system-super capability; missing is denied. */
  can_view_content?: boolean;
  platform_provided?: boolean;
  shared_across_tenants?: boolean;
  id: number;
  name: string;
  display_name: string;
  /** Effective category key (unset/unknown already mapped to the fallback by the API). */
  category?: string;
  description: string;
  /** 草稿正文 */
  content: string;
  /** 已发布正文；null = 从未发布 */
  published_content: string | null;
  /** 列表接口直接给出，避免返回正文后再由浏览器计算。 */
  has_unpublished_changes?: boolean;
  /** 列表接口直接给出，避免以未返回的 published_content 推断。 */
  is_published?: boolean;
  requires: SkillRequires | null;
  visibility: SkillVisibility;
  /** 审核生命周期状态；后端并行开发中可能缺失，用 resolveReviewStatus 容错归一化 */
  status?: SkillStatus;
  is_active: boolean;
  /** 作者用户 ID，编辑权判定用 */
  user_id?: number | null;
  /** 创建者显示名（nickname 优先退 username）；作者账号已注销时为空 */
  author?: string | null;
  /** 平台维护的内置技能：随版本更新，任何人都不能改/删（绑定不受限） */
  is_managed?: boolean;
  /** 线上能不能跑：published stage 有运行配置才为 true（草稿配好但未过审仍是 false） */
  is_executable?: boolean;
  /** 所属租户。创建时按作者租户落定，之后**不跟着人事变动走**——
   *  作者被调到别的租户时这里不变，要靠超管显式迁移（见 SkillEditor 的租户下拉）。 */
  owner_tenant_id?: number | null;
  /** 所属部门。跨租户迁移时后端会清空它（旧租户的部门在新租户里是悬空引用）。 */
  owner_dept_id?: number | null;
  /** 归属租户名，后端列表随行返回。租户已删时为空——那时列表仍要能打开，只是不显示名字。 */
  owner_tenant_name?: string | null;
  /** 归属部门名，口径同 owner_tenant_name */
  owner_dept_name?: string | null;
  created_at: string;
  updated_at: string;
}

/** P8 资产 kind（后端 VALID_ASSET_KINDS） */
export type SkillAssetKind = "script" | "reference" | "asset" | "data";

/** GET /api/v1/skills/{id}/assets → items[] 条目（不含内容字节） */
export interface SkillAssetItem {
  /** skill 目录内相对路径，可含中文与空格 */
  path: string;
  kind: string;
  size_bytes: number;
  sha256: string;
  source_repo: string | null;
  source_commit: string | null;
  created_by_agent: boolean;
  updated_at: string | null;
}

/** GET /api/v1/skills/{id}/assets 响应 */
export interface SkillAssetList {
  stage: string;
  items: SkillAssetItem[];
  total: number;
  total_bytes: number;
}

export interface SkillLoginState {
  enabled: boolean;
  env: Record<string, string>;
  paths: string[];
}

/** GET|PUT /api/v1/skills/{id}/exec-config 响应 */
export interface SkillExecConfig {
  stage: string;
  backend?: "local" | "remote";
  remote_environment_id?: string | null;
  remote_environment?: RemoteSandboxEnvironment | null;
  /** Local name:tag/name@digest; null for remote execution. */
  image: string | null;
  image_enabled: boolean;
  timeout_sec: number;
  writable_subdirs: string[];
  login_state?: SkillLoginState;
  /** 只管要不要出网；false = 容器完全禁网（--network none） */
  needs_network: boolean;
  warm_pool: boolean;
  /** 不投递给用户的产物 glob（迁移 047）；命中者不给下载链接，但仍列在产物清单里 */
  artifact_exclude: string[];
  updated_at: string | null;
}

/** PUT /api/v1/skills/{id}/exec-config 请求体（SkillExecConfigPayload） */
export interface LocalSkillExecConfigPayload {
  backend?: "local";
  image: string;
  timeout_sec: number;
  writable_subdirs: string[];
  login_state?: SkillLoginState;
  needs_network: boolean;
  warm_pool: boolean;
  artifact_exclude: string[];
}

export interface RemoteSandboxEnvironment {
  id: string;
  name: string;
  revision: string;
  enabled: boolean;
  description: string | null;
  max_timeout_sec: number;
  network_description: string | null;
}

export type SkillExecConfigPayload =
  | LocalSkillExecConfigPayload
  | {
      login_state?: SkillLoginState;
      backend: "remote";
      remote_environment_id: string;
      timeout_sec: number;
      artifact_exclude: string[];
    };

/**
 * GET|PUT /api/v1/skills/{id}/user-env 响应（迁移 041）。
 * **含值，只有属主本人拿得到**——超管也没有"读别人的值"这个接口形态。
 */
export interface SkillUserEnv {
  /** {变量名: 值} 当前生效的这份配置 */
  env: Record<string, string>;
  /** 该 skill 的 .env.example / .env.template 声明的键名（表单据此渲染） */
  declared_keys: string[];
  updated_at: string | null;
}

/** GET /api/v1/skills/{id}/user-env/meta 响应（**永不含值**，可给非属主/超管） */
export interface SkillUserEnvMeta {
  /** 该 skill 是否声明了 env 模板资产；false = 不显示配置入口 */
  configurable: boolean;
  template_path: string | null;
  /** 模板取自 published 还是 draft */
  template_stage: string | null;
  declared_keys: string[];
  /** 该用户已配置的键名（只有名字，没有值） */
  configured_keys: string[];
}

/** PUT /api/v1/skills/{id}/user-env 请求体：**全量替换**，缺的键即删除 */
export interface SkillUserEnvPayload {
  env: Record<string, string>;
}

/** GET /api/v1/sandbox-images → items[] 条目（取不到时前端降级为手工输入镜像名） */
export interface SandboxImage {
  id: number;
  name: string;
  tag: string;
  digest: string | null;
  is_enabled: boolean;
  description: string | null;
  /**
   * 展示用引用串：digest 非空为 `name@digest`，否则 `name:tag`。
   * 写 exec-config 时不能用它——见 sandboxImageValue。
   */
  ref: string;
  /**
   * 本机是否真有这个镜像。**登记 ≠ 存在**：白名单记的是"被批准可用"，
   * 不保证宿主机上真有。选了不存在的镜像，要到运行那一刻才以 docker 原文炸
   * （exit 125 + pull access denied）。
   *
   * 三态：true=有；false=登记了但不存在；**null/undefined=docker 不可达**，
   * 无从判断。后两者不能混——docker 不可达时整个部署都跑不了 skill，
   * 那时把每一项都标成"不存在"会把人引去逐个重建镜像，而该做的是查 docker.sock。
   */
  present?: boolean | null;
}

/** requires.tools 的候选项（GET /api/v1/skills/requires-options → tools[]） */
export interface RequiresToolOption {
  /** 写进 requires.tools 的值 */
  name: string;
  display_name: string;
  /** native | mcp（后端只返这两类；未知值按 other 分区展示） */
  tool_type: string;
  category: string | null;
  description: string | null;
}

/** GET /api/v1/skills/requires-options 响应 */
export interface RequiresOptions {
  tools: RequiresToolOption[];
}

export type RequiresKind = "tool";

/** 一条依赖缺口；available / globally_enabled 两个 bool 决定修复动作 */
export interface SkillRequiresGap {
  name: string;
  kind: RequiresKind;
  available: boolean;
  tool_type: string | null;
  globally_enabled: boolean;
}

/** 单个已发布 skill 在该应用下的生效状态 */
export interface AppSkillDiagnosticItem {
  can_view_content?: boolean;
  skill_id: number;
  skill_name: string;
  display_name: string | null;
  effective: boolean;
  /** null | missing_tools */
  reason: string | null;
  /** 工具依赖缺口 */
  missing: SkillRequiresGap[];
}

/** GET /api/v1/apps/{appId}/skills/diagnostics 响应 */
export interface AppSkillDiagnostics {
  app_id: number;
  items: AppSkillDiagnosticItem[];
  total: number;
  effective_count: number;
  blocked_count: number;
}

/** 应用-Skill 绑定行（GET /api/v1/apps/{appId}/skills，含 skill 摘要） */
export interface AppSkill {
  /** Safe binding metadata; absent for deleted or legacy targets. */
  visibility?: SkillVisibility | null;
  /** Server-masked creator username only; never the full username. */
  owner_username_masked?: string | null;
  available?: boolean;
  unavailable_reason?: string | null;
  owner_tenant_id?: number | null;
  owner_tenant_name?: string | null;
  id: number;
  app_id: number;
  skill_id: number;
  created_at?: string;
  updated_at?: string;
  // skill 摘要（后端可能平铺或嵌套，两种形状都兼容）
  skill_name?: string;
  skill_display_name?: string;
  display_name?: string;
  description?: string;
  published_content?: string | null;
  is_published?: boolean;
  skill?: Partial<Skill>;
}

/** GET|PUT /api/v1/apps/{appId}/agent-md 响应 */
export interface AgentMdResponse {
  /** PUT 时为入库后的归一化全文（可能与提交内容不同，须据此回填编辑器） */
  content: string | null;
  /** 解析后的 frontmatter（不含 model：模型真源在应用设置，写入即被剥离） */
  frontmatter: Record<string, unknown> | null;
  is_legacy: boolean;
  /** 非阻断提示（如 frontmatter model 已被剥离）；GET 恒为 null */
  warnings?: string[] | null;
}

/** GET /api/v1/prompt-variables 条目（形状宽松，后端并行开发中） */
export interface PromptVariable {
  name: string;
  description?: string;
}
