"use client";
import { useWorkspace } from "@/app/components/WorkspaceProvider";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertTriangle, Loader2, X } from "lucide-react";
import MarkdownRenderer from "@/components/MarkdownRenderer";
import ReviewLogDialog from "@/components/ReviewLogDialog";
import VisibilitySelect from "@/components/VisibilitySelect";
import SkillTenantSelect from "./SkillTenantSelect";
import DeptSelect from "@/components/DeptSelect";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSkillCategories } from "@/hooks/useSkillCategories";
import { useOrganization } from "@/hooks/useOrganization";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import axios from "@/lib/axios";
import { SKILL_DESCRIPTION_MAX_LENGTH, isValidSkillName } from "@/lib/skillValidation";
import { normalizeRequiresList } from "@/lib/skillRequires";
import { SKILL_BODY_SCAFFOLD } from "@/lib/skillScaffold";
import { useRequiresOptions } from "@/hooks/useRequiresOptions";
import { RequiresToolsSelector } from "./RequiresSelector";
import {
  hasUnpublishedChanges as computeUnpublishedChanges,
  resolveReviewStatus,
  reviewStatusBadge,
} from "@/lib/reviewStatus";
import type { Skill, SkillVisibility } from "@/types/skill";
import type { SkillPayload } from "@/hooks/useSkills";

import SkillCreatorDialog from "./SkillCreatorDialog";

interface SkillEditorProps {
  /** 编辑模式传入已加载的 skill；新建传 null */
  skill: Skill | null;
  saving: boolean;
  /** 具备审核权（超管/租户管理员）：显示「发布」（自审即过）；否则显示「提交审核」 */
  canReview: boolean;
  /** 无编辑权限时隐藏写操作并禁用字段。 */
  readOnly?: boolean;
  /** 编辑权限不扩大发布及提交审核权限。 */
  canManageLifecycle?: boolean;
  /** 独立发布权限；未传入时保留新建页原有审核权限规则。 */
  canPublish?: boolean;
  /**
   * 超级管理员：显示「所属租户」下拉，可把 Skill 迁到别的租户。
   *
   * 只对超管开放，是因为迁移会把内容从一个租户搬到另一个租户 —— 租户管理员若能做，
   * 就等于能把别人租户的东西拉进自己租户。后端 `_apply_tenant_transfer` 同判据。
   */
  isSuperAdmin?: boolean;
  /**
   * 租户管理员：可以指定这个 Skill 归属本租户内的哪个部门。
   *
   * 归属部门决定「本部门及以下」这个范围从哪一层开始算 —— 挂在`技术部`的东西
   * `开发组`能复用，挂在`开发组`的只有开发组能用。这是跨层级复用的开关。
   * 不给部门管理员，是因为改归属等于把内容搬到别的部门名下（2026-08-20 裁定：
   * 部门管理员只看不改）。
   */
  isTenantAdmin?: boolean;
  /** 迁移到指定租户；独立于表单保存，也不走审核（见后端 PUT /skills/{id}/tenant） */
  onTransferTenant?: (tenantId: number) => Promise<void>;
  onSaveDraft: (payload: SkillPayload) => void;
  onPublish: (payload: SkillPayload) => void;
  /** 普通用户提交审核（先保存草稿再 submit-review） */
  onSubmitReview: (payload: SkillPayload) => void;
  /** 「对照」入口（草稿 vs 已发布）；从未发布时不显示 */
  onShowDiff?: () => void;
  onCancel: () => void;
  /** 上次保存返回的 requires warnings（不阻断保存，但要留在页面上直到用户主动关闭） */
  warnings?: string[];
  onDismissWarnings?: () => void;
}

export default function SkillEditor({
  skill,
  saving,
  canReview,
  readOnly = false,
  canManageLifecycle = true,
  canPublish = canManageLifecycle && canReview,
  isSuperAdmin = false,
  isTenantAdmin = false,
  onTransferTenant,
  onSaveDraft,
  onPublish,
  onSubmitReview,
  onShowDiff,
  onCancel,
  warnings = [],
  onDismissWarnings,
}: SkillEditorProps) {
  const t = useTranslations("skills");
  const tc = useTranslations("common");
  const tr = useTranslations("reviews");

  const [name, setName] = useState(skill?.name || "");
  const [reviewLogOpen, setReviewLogOpen] = useState(false);
  const [displayName, setDisplayName] = useState(skill?.display_name || "");
  // "" = 未选，保存时不带该字段，后端保持原值（新建则归兜底分类）。
  const [category, setCategory] = useState(skill?.category || "");
  const { categories, fallback, labelOf } = useSkillCategories();
  const [description, setDescription] = useState(skill?.description || "");
  // 新建时用脚手架起头（编辑既有 skill 绝不注入，避免污染已有正文）
  const [content, setContent] = useState(skill ? skill.content || "" : SKILL_BODY_SCAFFOLD);
  const [requiresTools, setRequiresTools] = useState<string[]>(
    normalizeRequiresList(skill?.requires?.tools)
  );
  const [visibility, setVisibility] = useState<SkillVisibility>(skill?.visibility || "tenant");
  // 归属部门：决定「本部门及以下」从哪一层开始算。
  // 默认取 skill 已有的；新建时留 null，由后端落成作者所在部门 ——
  // 前端不猜这个默认值，猜错会把 skill 挂到错误的部门下并连带改变可见范围。
  const [ownerDeptId, setOwnerDeptId] = useState<number | null>(skill?.owner_dept_id ?? null);
  const [variables, setVariables] = useState<string[]>([]);
  const { options: requiresOptions } = useRequiresOptions();

  // skill 异步加载完成后回填表单
  //
  // 每个字段都要 `?? ""` 兜底：这些列在库里都可空，而 state 之后会被当字符串用
  // （`name.trim()`、`description.length`）。上面的 useState 初始值有 `|| ""`，
  // 这里当初没有 —— 于是空 display_name 的 skill 一打开详情页就
  // "Cannot read properties of null (reading 'trim')"，整页白屏。
  //
  // 真实触发者是导入功能：SKILL.md 的 frontmatter 没写 display_name 时它存 NULL
  // （有意为之，留空让用户填）。手工建的 skill 那一栏是空串，所以这个缺陷一直没被
  // 碰到 —— 它等的是第一个真的存了 NULL 的来源。
  useEffect(() => {
    if (skill) {
      setName(skill.name ?? "");
      setDisplayName(skill.display_name ?? "");
      setCategory(skill.category ?? "");
      setDescription(skill.description ?? "");
      setContent(skill.content ?? "");
      setRequiresTools(normalizeRequiresList(skill.requires?.tools));
      setVisibility(skill.visibility ?? "tenant");
      setOwnerDeptId(skill.owner_dept_id ?? null);
    }
  }, [skill]);

  // 可用变量提示（后端并行开发中，拿不到就静默隐藏）
  useEffect(() => {
    axios
      .get("/api/v1/prompt-variables", { suppressErrorToast: true } as any)
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data?.items || res.data?.variables;
        if (Array.isArray(list)) {
          setVariables(list.map((v: any) => (typeof v === "string" ? v : v?.name)).filter(Boolean));
        }
      })
      .catch(() => {});
  }, []);

  const nameInvalid = name.length > 0 && !isValidSkillName(name);
  const descriptionTooLong = description.length > SKILL_DESCRIPTION_MAX_LENGTH;
  const canSubmit =
    !saving &&
    name.trim().length > 0 &&
    !nameInvalid &&
    description.trim().length > 0 &&
    !descriptionTooLong;

  // 四态审核状态（后端 status 缺失时按 published_content 兜底推断）
  const status = skill ? resolveReviewStatus(skill.status, skill.published_content) : null;
  const statusBadge = status ? reviewStatusBadge(status) : null;
  const isPublished = skill != null && skill.published_content !== null;
  const isPending = status === "pending_review";
  // 已保存或本地编辑未保存，与已发布版本有差异都算「有未发布修改」
  const showUnpublishedChanges =
    skill != null &&
    (skill.has_unpublished_changes === true ||
      computeUnpublishedChanges(skill.content, skill.published_content) ||
      computeUnpublishedChanges(content, skill.published_content));

  const canChooseDept = !readOnly && (isSuperAdmin || isTenantAdmin);

  const payload = useMemo<SkillPayload>(
    () => ({
      name: name.trim(),
      display_name: displayName.trim(),
      ...(category ? { category } : {}),
      description: description.trim(),
      content,
      requires: {
        tools: requiresTools,
      },
      visibility,
      // 只有有权修改且实际更改了部门才发送；省略时后端保留原值或采用作者部门。
      ...(canChooseDept && ownerDeptId != null && ownerDeptId !== skill?.owner_dept_id
        ? { owner_dept_id: ownerDeptId }
        : {}),
    }),
    [name, displayName, category, description, content, requiresTools, visibility,
     ownerDeptId, canChooseDept, skill?.owner_dept_id]
  );

  // 谁能改归属部门：超管与租户管理员。部门管理员按 2026-08-20 的裁定只看不改，
  // 普通用户的 skill 固定挂在自己部门。这里只管**显示**，边界在后端。
  const { departments } = useOrganization();
  const { user: currentUser } = useCurrentUser();
  const workspace = useWorkspace();
  const currentUserTenantId = workspace.enabled ? workspace.tenant?.id ?? null : currentUser?.tenant_id ?? null;

  // 只列该 skill 所属租户的部门。列全部的话，超管会在一个属于租户 A 的 skill 上
  // 选到租户 B 的部门 —— 那是一条跨租户的悬空归属，后端会拒，但用户不知道为什么。
  const deptsOfOwnerTenant = useMemo(() => {
    const tid = skill?.owner_tenant_id ?? currentUserTenantId;
    if (tid == null) return departments;
    return departments.filter((d) => d.tenant_id === tid);
  }, [departments, skill?.owner_tenant_id, currentUserTenantId]);

  return (
    <Card data-workspace-dirty={!readOnly && (
      name !== (skill?.name || "") || displayName !== (skill?.display_name || "") ||
      category !== (skill?.category || "") ||
      description !== (skill?.description || "") || content !== (skill ? skill.content || "" : SKILL_BODY_SCAFFOLD) ||
      visibility !== (skill?.visibility || "tenant") || ownerDeptId !== (skill?.owner_dept_id ?? null) ||
      JSON.stringify(requiresTools) !== JSON.stringify(normalizeRequiresList(skill?.requires?.tools))
    ) ? "true" : undefined}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {/* 只读态说「编辑」是骗人的——页面上一个能改的地方都没有 */}
            <CardTitle>
              {readOnly ? t("viewSkill") : skill ? t("editSkill") : t("createSkill")}
            </CardTitle>
            {statusBadge && (
              <Badge variant={statusBadge.variant} className={statusBadge.className}>
                {t(statusBadge.labelKey)}
              </Badge>
            )}
            {showUnpublishedChanges && (
              <Badge variant="outline" className="text-amber-600 border-amber-300">
                {t("statusUnpublishedChanges")}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            {!readOnly && !skill && <SkillCreatorDialog disabled={saving} />}
            {readOnly && (
              // 内置技能：说清「为什么没有保存按钮」。凭空少一排按钮会让人以为界面坏了
              <p className="text-sm text-muted-foreground mr-2">{t("managedHint")}</p>
            )}
            <Button variant="outline" onClick={onCancel} disabled={saving}>
              {readOnly ? tc("back") : tc("cancel")}
            </Button>
            {skill != null && isPublished && onShowDiff && (
              <Button variant="outline" onClick={onShowDiff} disabled={saving}>
                {t("diffCompare")}
              </Button>
            )}
            {!readOnly && (
              <>
            {/* 审核中也允许继续保存草稿 */}
            <Button variant="secondary" onClick={() => onSaveDraft(payload)} disabled={!canSubmit}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("saveDraft")}
            </Button>
            {canPublish ? (
              // 具备审核权：直接发布（自审即过，后端照写审计）
              <Button onClick={() => onPublish(payload)} disabled={!canSubmit}>
                {t("publish")}
              </Button>
            ) : canManageLifecycle && !canReview && (isPending ? (
              // 审核中：禁用提交按钮
              <Button disabled>{t("statusPendingReview")}</Button>
            ) : (
              <Button onClick={() => onSubmitReview(payload)} disabled={!canSubmit}>
                {t("submitReview")}
              </Button>
            ))}
              </>
            )}
          </div>
        </div>
        {/* 被驳回：提示 + 驳回理由入口（审核日志弹窗，惰性拉取） */}
        {status === "rejected" && (
          <p className="text-sm text-destructive mt-2">
            {t("rejectedHint")}{" "}
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-sm underline"
              onClick={() => setReviewLogOpen(true)}
            >
              {tr("viewRejectReason")}
            </Button>
          </p>
        )}
        <ReviewLogDialog
          targetType="skill"
          targetId={reviewLogOpen && skill ? skill.id : null}
          targetName={skill?.display_name || skill?.name}
          onOpenChange={(open) => !open && setReviewLogOpen(false)}
        />
      </CardHeader>
      <CardContent className="space-y-6">
        {/* 保存成功但依赖有缺口：留在页面上直到用户主动关闭，不做一闪而过的 toast */}
        {warnings.length > 0 && (
          <section
            aria-live="polite"
            className="rounded-md border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="h-4 w-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                  {t("saveWarningsTitle", { count: warnings.length })}
                </p>
                <ul className="mt-1.5 space-y-1 list-disc pl-4">
                  {warnings.map((warning) => (
                    <li
                      key={warning}
                      className="text-sm text-amber-900 break-words dark:text-amber-200"
                    >
                      {warning}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">
                  {t("saveWarningsHint")}
                </p>
              </div>
              {onDismissWarnings && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0 shrink-0"
                  aria-label={tc("close")}
                  onClick={onDismissWarnings}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="space-y-2">
            <Label htmlFor="skill-name">{t("name")} *</Label>
            <Input
              id="skill-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={readOnly}
              placeholder="weekly-report-format"
              className={nameInvalid ? "border-destructive" : ""}
            />
            <p className={`text-xs ${nameInvalid ? "text-destructive" : "text-muted-foreground"}`}>
              {nameInvalid ? t("nameInvalid") : t("nameHelp")}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="skill-display-name">{t("displayName")}</Label>
            <Input
              id="skill-display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={readOnly}
              placeholder={t("displayNamePlaceholder")}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="skill-category">{t("category")}</Label>
            <Select
              value={category || fallback}
              onValueChange={setCategory}
              disabled={readOnly || categories.length === 0}
            >
              <SelectTrigger id="skill-category">
                <SelectValue placeholder={t("category")} />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.key} value={c.key}>
                    {labelOf(c.key)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="skill-description">{t("description")} *</Label>
          <Textarea
            id="skill-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={readOnly}
            placeholder={t("descriptionPlaceholder")}
            rows={3}
            className={descriptionTooLong ? "border-destructive" : ""}
          />
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">{t("descriptionHelp")}</span>
            <span className={descriptionTooLong ? "text-destructive" : "text-muted-foreground"}>
              {description.length}/{SKILL_DESCRIPTION_MAX_LENGTH}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <Label>{t("content")}</Label>
          <Tabs defaultValue="edit">
            <TabsList>
              <TabsTrigger value="edit">{t("contentEdit")}</TabsTrigger>
              <TabsTrigger value="preview">{t("contentPreview")}</TabsTrigger>
            </TabsList>
            <TabsContent value="edit">
              <Textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                disabled={readOnly}
                placeholder={t("contentPlaceholder")}
                rows={16}
                className="font-mono text-sm"
              />
              {/* 各小节写法说明放这里而不是脚手架正文——正文会逐字注入 system prompt */}
              <p className="text-xs text-muted-foreground mt-2 whitespace-pre-line">
                {t("contentScaffoldHelp")}
              </p>
            </TabsContent>
            <TabsContent value="preview">
              <div className="border rounded-md p-4 min-h-[200px] max-h-[480px] overflow-y-auto">
                {content.trim() ? (
                  <MarkdownRenderer content={content} />
                ) : (
                  <p className="text-sm text-muted-foreground">{t("previewEmpty")}</p>
                )}
              </div>
            </TabsContent>
          </Tabs>
          {variables.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("availableVariables")}: {variables.join(", ")}
            </p>
          )}
        </div>

        <div>
          <RequiresToolsSelector
            options={requiresOptions.tools}
            selected={requiresTools}
            onChange={setRequiresTools}
          />
        </div>
        <p className="text-xs text-muted-foreground -mt-2">{t("requiresHelp")}</p>

        {/* 范围与归属是同一个决定的两半：「本部门及以下」里的「本部门」指哪个，
            由下面的归属部门决定。所以放在一个块里，而不是页面上隔开的两处设置。 */}
        <VisibilitySelect
          optionsClassName="lg:grid-cols-4"
          value={visibility}
          onChange={(value) => setVisibility(value as SkillVisibility)}
          disabled={readOnly}
          allowPublic={isSuperAdmin}
          footer={
            visibility === "dept" ? (
              <div className="pt-2 space-y-1">
                <label className="text-sm font-medium">{t("scopeOwnerDept")}</label>
                {canChooseDept ? (
                  <>
                    <DeptSelect
                      depts={deptsOfOwnerTenant}
                      value={ownerDeptId}
                      onChange={setOwnerDeptId}
                      disabled={readOnly}
                    />
                    <p className="text-xs text-muted-foreground">{t("scopeOwnerDeptHint")}</p>
                  </>
                ) : (
                  /* 不能改的人看到的是结论，不是一个灰掉的下拉 —— 灰掉的控件
                     让人以为"再试试就能点"，一句话说清为什么更省事。 */
                  <p className="text-xs text-muted-foreground">
                    {skill?.owner_dept_name || t("scopeOwnerDeptLocked")}
                  </p>
                )}
              </div>
            ) : null
          }
        />

        {/* 新建时不显示：租户由后端按作者落定，这时候让人选一个反而能建出
            "作者不在该租户"的数据。只在编辑已有 skill 时提供迁移。 */}
        {!workspace.enabled && isSuperAdmin && skill && !readOnly && onTransferTenant && (
          <SkillTenantSelect
            currentTenantId={skill.owner_tenant_id ?? null}
            onTransfer={onTransferTenant}
          />
        )}
      </CardContent>
    </Card>
  );
}
