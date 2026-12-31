"use client";
import { useWorkspace } from "@/app/components/WorkspaceProvider";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import VisibilityIcon from "@/components/VisibilityIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import SkillInsightsDialog from "./components/SkillInsightsDialog";
import SkillImportDialog from "./components/SkillImportDialog";
import SkillOrgFilter, {
  defaultOrgFilter,
  type SkillOrgFilterValue,
} from "./components/SkillOrgFilter";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Plus, Search, Sparkles, Star, Terminal, Upload } from "lucide-react";
import { useDebounce } from "use-debounce";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useSkills, type SkillReference } from "@/hooks/useSkills";
import { resolveReviewStatus, reviewStatusBadge } from "@/lib/reviewStatus";
import { getSkillOwnerLabel } from "@/lib/skillOwnerLabel";
import { canEditSkill, canDeleteSkill } from "@/lib/skillPermissions";
import { filterSkillsByCreator, getSkillCreators } from "@/lib/skillCreatorFilter";
import { useSkillCategories } from "@/hooks/useSkillCategories";
import { checkDeptAdmin, checkSuperAdmin, checkTenantAdmin } from "@/lib/clientPermissions";
import type { Skill } from "@/types/skill";



export default function SkillsPage() {
  const router = useRouter();
  const t = useTranslations("skills");
  const tw = useTranslations("navigation");
  const tc = useTranslations("common");
  const { user, loading: userLoading } = useCurrentUser();
  const isSuperAdmin = checkSuperAdmin(user);
  const workspace = useWorkspace();
  const isTenantAdmin = checkTenantAdmin(user);
  const isDeptAdmin = checkDeptAdmin(user);
  const canFilterCreators = !userLoading && (isSuperAdmin || isTenantAdmin);

  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebounce(search, 300);
  const [creatorId, setCreatorId] = useState<number | null>(null);

  // 组织筛选。null = 这个角色不显示筛选器（普通用户）。
  const [orgFilter, setOrgFilter] = useState<SkillOrgFilterValue | null>(null);
  const [orgFilterReady, setOrgFilterReady] = useState(false);

  // 默认值要等 user 到齐才能算 —— 首渲染时 user 是 null，那时算出来的默认值
  // 是「全部」，会让部门管理员先看到一屏全租户的东西再跳回本部门。
  useEffect(() => {
    if (!user || orgFilterReady) return;
    setOrgFilter(
      defaultOrgFilter({
        isSuperAdmin,
        isTenantAdmin,
        isDeptAdmin,
        userTenantId: user.tenant_id ?? null,
        userDeptId: user.dept_id ?? null,
      })
    );
    setOrgFilterReady(true);
  }, [user, orgFilterReady, isSuperAdmin, isTenantAdmin, isDeptAdmin]);

  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selection, setSelection] = useState<{ id: number; scope: string } | null>(null);
  const scope = `${user?.id}:${workspace.tenant?.id}`;
  const { skills, loading, deleteSkill, refresh } = useSkills(debouncedSearch || undefined, {
    tenantId: workspace.enabled ? null : orgFilter?.tenantId ?? null,
    deptId: orgFilter?.deptId ?? null,
  });
  const selected = selection?.scope === scope ? skills.find(skill => skill.id === selection.id) : null;
  const creators = useMemo(() => canFilterCreators ? getSkillCreators(skills) : [], [skills, canFilterCreators]);
  useEffect(() => {
    if (!canFilterCreators) setCreatorId(null);
  }, [canFilterCreators]);
  const creatorFiltered = useMemo(
    () => {
      const rows = filterSkillsByCreator(skills, canFilterCreators ? creatorId : null);
      return favoritesOnly ? rows.filter(skill => skill.is_favorite) : rows;
    },
    [skills, creatorId, canFilterCreators, favoritesOnly]
  );
  // 分类来自系统设置；"全部" 是界面自带的。
  const { categories, fallback, labelOf } = useSkillCategories();
  const [selectedCategory, setCategory] = useState<string>("all");
  const category = categories.some((item) => item.key === selectedCategory) ? selectedCategory : "all";
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const skill of creatorFiltered) {
      const key = skill.category || fallback;
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [creatorFiltered, fallback]);
  const filteredSkills = useMemo(
    () =>
      category === "all"
        ? creatorFiltered
        : creatorFiltered.filter((skill) => (skill.category || fallback) === category),
    [creatorFiltered, category, fallback]
  );

  const skillGroups = [
    { key: "createdByMe", skills: filteredSkills.filter(skill => skill.user_id === user?.id) },
    { key: "organizationShared", skills: filteredSkills.filter(skill => skill.user_id !== user?.id) },
  ] as const;

  // 删除被引用时（409）弹引用应用清单
  const [referencedApps, setReferencedApps] = useState<SkillReference[] | null>(null);
  const [deletingSkill, setDeletingSkill] = useState<Skill | null>(null);
  const [forceDeleting, setForceDeleting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const handleDelete = async (skill: Skill) => {
    if (!confirm(t("deleteConfirm", { name: skill.name }))) return;
    const result = await deleteSkill(skill.id);
    if (!result.ok && result.referencedBy) {
      setDeletingSkill(skill);
      setReferencedApps(result.referencedBy);
    }
  };

  const closeDeleteConflict = () => {
    setReferencedApps(null);
    setDeletingSkill(null);
  };

  // 后端的 force 删除是一个原子操作：先删全部 app_skills 绑定，再删 Skill。
  // 不在浏览器逐条调用解绑接口，否则某一条失败就会留下难以解释的半解绑状态。
  const handleForceDelete = async () => {
    if (!deletingSkill) return;
    setForceDeleting(true);
    try {
      const result = await deleteSkill(deletingSkill.id, true);
      if (result.ok) {
        closeDeleteConflict();
      } else if (result.referencedBy) {
        // 若有其他人刚好又绑定了此 Skill，后端会再次给 409；刷新列表后让
        // 管理员看到当前真实的引用，而不是沿用第一次删除时的旧列表。
        setReferencedApps(result.referencedBy);
      }
    } finally {
      setForceDeleting(false);
    }
  };

  // P5 开放自建：普通用户也可进入 Skill 列表创建自己的 Skill（可见范围由后端裁剪）
  if (userLoading || !user) {
    return <div className="flex items-center justify-center h-64">{tc("loading")}</div>;
  }

  return (
    <div className="container mx-auto p-6">
      <div className="flex justify-between items-center mb-6 gap-4">
        <div>
          <p className="text-muted-foreground">{t("pageDescription")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="pl-8 w-56"
            />
          </div>
          {canFilterCreators && (
            <Select value={creatorId === null ? "all" : String(creatorId)} onValueChange={(value) => setCreatorId(value === "all" ? null : Number(value))}>
              <SelectTrigger className="w-44" aria-label={t("filterCreator")}>
                <SelectValue placeholder={t("allCreators")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("allCreators")}</SelectItem>
                {creators.map((creator) => <SelectItem key={creator.userId} value={String(creator.userId)}>{creator.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {orgFilter && !workspace.enabled && (
            <SkillOrgFilter
              value={orgFilter}
              onChange={setOrgFilter}
              isSuperAdmin={isSuperAdmin}
              userTenantId={user.tenant_id ?? null}
              userDeptId={user.dept_id ?? null}
              labels={{
                allTenants: t("filterAllTenants"),
                allDepts: t("filterAllDepts"),
                tenant: t("filterTenant"),
                dept: t("filterDept"),
                reset: t("filterReset"),
                deptIncludesChildren: t("filterDeptIncludesChildren"),
              }}
            />
          )}
          {/* 导入放在新建左边：从别处搬一个现成 skill 进来，比从空白开始更常见 */}
          <Button
            variant={favoritesOnly ? "secondary" : "outline"}
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
          >
            <Star className={favoritesOnly ? "mr-2 h-4 w-4 fill-current" : "mr-2 h-4 w-4"} />
            {t("favoritesOnly")}
          </Button>
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4 mr-2" />
            {t("importSkill")}
          </Button>
          <Button onClick={() => router.push("/skills/new")}>
            <Plus className="h-4 w-4 mr-2" />
            {t("createSkill")}
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : skills.length === 0 ? (
            <div className="text-center py-12">
              <Sparkles className="mx-auto h-12 w-12 text-muted-foreground/50 mb-4" />
              <h3 className="text-lg font-medium mb-2">{t("noSkills")}</h3>
              <p className="text-muted-foreground mb-4">{t("noSkillsDesc")}</p>
              <Button onClick={() => router.push("/skills/new")}>{t("createSkill")}</Button>
            </div>
          ) : (
            <>
              {categories.length > 0 && (
                <div role="tablist" aria-label={t("category")} className="mb-4 flex flex-wrap gap-2">
                  {[{ key: "all", count: creatorFiltered.length }, ...categories.map((c) => ({ key: c.key, count: categoryCounts[c.key] || 0 }))].map(
                    ({ key, count }) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={category === key}
                        onClick={() => setCategory(key)}
                        className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                          category === key
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {key === "all" ? t("categoryAll") : labelOf(key)}
                        <span className="ml-1 text-xs opacity-70">{count}</span>
                      </button>
                    )
                  )}
                </div>
              )}
              {creatorFiltered.length > 0 && filteredSkills.length === 0 ? (
                <div className="py-12 text-center">
                  <h3 className="mb-2 text-lg font-medium">{t("noSkillsInCategory")}</h3>
                  <Button onClick={() => setCategory("all")} variant="outline">
                    {t("categoryAll")}
                  </Button>
                </div>
              ) : favoritesOnly && filteredSkills.length === 0 ? (
                <div className="py-12 text-center">
                  <h3 className="mb-2 text-lg font-medium">{t("emptyFavorites")}</h3>
                  <Button onClick={() => setFavoritesOnly(false)} variant="outline">
                    {t("showAllSkills")}
                  </Button>
                </div>
              ) : filteredSkills.length === 0 ? (
                <div className="py-12 text-center">
                  <h3 className="mb-2 text-lg font-medium">{t("noSkillsForCreator")}</h3>
                  <Button onClick={() => setCreatorId(null)} variant="outline">
                    {t("allCreators")}
                  </Button>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("displayName")}</TableHead>
                      <TableHead className="max-w-md">{t("description")}</TableHead>
                      {canFilterCreators && <TableHead className="whitespace-nowrap">{t("author")}</TableHead>}
                      <TableHead className="whitespace-nowrap">{t("columnOwner")}</TableHead>
                      <TableHead className="whitespace-nowrap">{tc("status")}</TableHead>
                      <TableHead className="text-right">{tc("actions")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  {skillGroups.filter(group => group.skills.length > 0).map(group => (
                    <TableBody key={group.key} aria-labelledby={group.key}>
                      <tr className="border-y bg-muted/40">
                        <th id={group.key} scope="rowgroup" colSpan={canFilterCreators ? 6 : 5}
                          className="px-4 py-2 text-left text-sm font-semibold">
                          {t(group.key)} <span className="ml-1 font-normal text-muted-foreground">{group.skills.length}</span>
                        </th>
                      </tr>
                      {group.skills.map((skill) => {
                      const status = resolveReviewStatus(
                        skill.status,
                        skill.is_published ? "" : null
                      );
                      const badge = reviewStatusBadge(status);
                      const unpublishedChanges = skill.has_unpublished_changes === true;
                      const canEdit = canEditSkill(skill, user, isSuperAdmin, isTenantAdmin, workspace.enabled ? workspace.tenant?.id ?? null : undefined);
                      const sharedAcrossTenants = workspace.enabled && !skill.platform_provided && skill.shared_across_tenants;
                      const visibilityLabel = sharedAcrossTenants
                        ? tw("sharedAcrossTenants")
                        : t(`visibility_${skill.visibility}`);
                      const owner = getSkillOwnerLabel(skill);
                      const canDelete = canDeleteSkill(skill, user, isSuperAdmin, isTenantAdmin, workspace.enabled ? workspace.tenant?.id ?? null : undefined);
                      return (
                        <TableRow
                          key={skill.id}
                          className="cursor-pointer"
                          onClick={() => setSelection({ id: skill.id, scope })}
                        >
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <span title={visibilityLabel} role="img" aria-label={visibilityLabel} className="inline-flex shrink-0">
                                <VisibilityIcon visibility={sharedAcrossTenants ? "public" : skill.visibility} />
                              </span>
                              {/* 不换行：加了徽标后这一格更窄，中文显示名会被压成一列一个字 */}
                              <button
                                type="button"
                                aria-haspopup="dialog"
                                className="whitespace-nowrap rounded hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {skill.display_name || skill.name}
                              </button>
                              {skill.is_favorite && (
                                <Star className="h-4 w-4 shrink-0 fill-current text-primary" aria-label={t("favorited")} />
                              )}
                              {/* 会在沙箱里跑代码的 skill：图标而非徽标，这一列还要放
                            「平台维护」徽标，两个方块并排会把显示名挤掉 */}
                              {skill.is_executable && (
                                <Terminal className="h-3.5 w-3.5 shrink-0 text-sky-600">
                                  <title>{t("executableHint")}</title>
                                </Terminal>
                              )}
                              {/* 平台维护来源及更新说明。 */}
                              {skill.is_managed && (
                                <Badge
                                  variant="outline"
                                  className="text-xs shrink-0 font-normal"
                                  title={t("managedHint")}
                                >
                                  {t("managed")}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="max-w-md">
                            <span className="line-clamp-2 text-sm text-muted-foreground">
                              {skill.description}
                            </span>
                          </TableCell>
                          {canFilterCreators && <TableCell className="text-sm">
                            {/* 作者账号注销后 author 为空：显示占位符而不是空白单元格，
                            空白会让人以为是渲染坏了 */}
                            {skill.author || <span className="text-muted-foreground">—</span>}
                          </TableCell>}
                          {/* 部门共享显示部门；其余共享范围显示资源所属组织。 */}
                          <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                            {owner.label ? (
                              <span title={owner.title || undefined}>{owner.label}</span>
                            ) : (
                              <span className="italic">{t("ownerUnassigned")}</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-1">
                              <Badge variant={badge.variant} className={badge.className}>
                                {t(badge.labelKey)}
                              </Badge>
                              {unpublishedChanges && (
                                <Badge
                                  variant="outline"
                                  className="text-amber-600 border-amber-300"
                                >
                                  {t("statusUnpublishedChanges")}
                                </Badge>
                              )}
                              {!skill.is_active && (
                                <Badge variant="destructive">{t("inactive")}</Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-end gap-2">
                              {/* Shared users open the safe summary and their own variable settings. */}
                              <>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => router.push(`/skills/${skill.id}`)}
                                  >
                                    {canEdit && skill.can_view_content === true ? tc("edit") : tc("view")}
                                  </Button>
                                  {canEdit && canDelete && <Button
                                    variant="destructive"
                                    size="sm"
                                    onClick={() => handleDelete(skill)}
                                  >
                                    {tc("delete")}
                                  </Button>}
                              </>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    </TableBody>
                  ))}
                </Table>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* 删除冲突：被应用引用（409） */}
      <Dialog
        open={referencedApps !== null}
        onOpenChange={(open) => {
          if (!open && !forceDeleting) {
            closeDeleteConflict();
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">{t("cannotDelete")}</DialogTitle>
            <DialogDescription>
              {t("skillInUse", {
                name: deletingSkill?.name || "",
                count: referencedApps?.length || 0,
              })}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-60 overflow-y-auto space-y-2">
            {(referencedApps || []).map((app, index) => (
              <div key={app.id ?? index} className="p-3 bg-muted rounded-lg border text-sm">
                {app.name || app.app_name || String(app)}
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button disabled={forceDeleting} variant="outline" onClick={closeDeleteConflict}>
              {tc("close")}
            </Button>
            <Button disabled={forceDeleting} variant="destructive" onClick={handleForceDelete}>
              {forceDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("unbindAllAndDelete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selected && (
        <SkillInsightsDialog
          key={`${scope}:${selected.id}`}
          skill={selected}
          onClose={() => setSelection(null)}
          onFavoriteChange={() => void refresh()}
        />
      )}
      <SkillImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </div>
  );
}
