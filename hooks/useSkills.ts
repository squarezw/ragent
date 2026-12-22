import useSWR from "swr";
import { useTranslations } from "next-intl";
import axios from "@/lib/axios";
import { toast } from "sonner";
import { useInvalidateAppSkillDiagnostics } from "@/hooks/useAppSkillDiagnostics";
import type { Skill, SkillRequires, SkillVisibility } from "@/types/skill";
import type { SkillDiff } from "@/types/review";

export interface SkillPayload {
  name: string;
  display_name: string;
  /** Global Skill category key managed in System Settings. */
  category?: string;
  description: string;
  content: string;
  requires: SkillRequires;
  visibility: SkillVisibility;
  is_active?: boolean;
  /** 迁移到别的租户。**仅超级管理员**，后端强制（普通更新不带这个字段）。 */
  owner_tenant_id?: number | null;
}

/** 删除 Skill 冲突（409）时，后端返回的已绑定数字员工摘要。 */
export interface SkillReference {
  id?: number | string;
  name?: string;
  app_name?: string;
}

/** 后端列表形状兼容：数组或 {items}/{skills} 包裹 */
function unwrapSkillList(data: unknown): Skill[] {
  if (Array.isArray(data)) return data as Skill[];
  const obj = data as { items?: Skill[]; skills?: Skill[] } | undefined;
  return obj?.items || obj?.skills || [];
}

const fetcher = async (url: string) => {
  const response = await axios.get(url);
  return response.data;
};

/** 列表筛选条件。**只收窄可见范围，不放宽** —— 真正的边界在后端。 */
export interface SkillListFilters {
  /** 归属租户。仅超管的选项里会出现别人的租户 */
  tenantId?: number | null;
  /** 归属部门，含该部门的全部下级（子树由后端按 dept.path 展开） */
  deptId?: number | null;
}

// Skill 全局 CRUD（形状照 useAppTools）
export const useSkills = (query?: string, filters?: SkillListFilters) => {
  const t = useTranslations("skills");
  const invalidateDiagnostics = useInvalidateAppSkillDiagnostics();

  // 用 URLSearchParams 而不是手拼 `?a=1&b=2`：条件是可选的，手拼要处理
  // 「第一个参数用 ? 后面用 &」，漏一处就是一个不生效的筛选 —— 而不生效的
  // 筛选看起来只是「结果比预期多」，不像 bug。
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (filters?.tenantId != null) params.set("tenant_id", String(filters.tenantId));
  if (filters?.deptId != null) params.set("dept_id", String(filters.deptId));
  const qs = params.toString();
  const url = `/api/v1/skills${qs ? `?${qs}` : ""}`;

  const { data, error, isLoading, mutate } = useSWR(url, fetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
    dedupingInterval: 3000,
  });

  const createSkill = async (payload: SkillPayload): Promise<Skill | null> => {
    try {
      const res = await axios.post("/api/v1/skills", payload);
      toast.success(t("createSuccess"));
      mutate();
      return res.data;
    } catch (error: any) {
      console.error("Create skill error:", error);
      return null;
    }
  };

  const deleteSkill = async (
    skillId: number,
    force = false
  ): Promise<{ ok: boolean; referencedBy?: SkillReference[] }> => {
    try {
      await axios.delete(`/api/v1/skills/${skillId}${force ? "?force=true" : ""}`, {
        // 409（被应用引用）由调用方弹引用清单，不走全局错误 toast
        suppressErrorToast: true,
      } as any);
      toast.success(t("deleteSuccess"));
      mutate();
      // force 删除会连带解绑应用，被引用应用的诊断随之变化
      invalidateDiagnostics();
      return { ok: true };
    } catch (error: any) {
      if (error.response?.status === 409) {
        const detail = error.response.data?.detail;
        const referencedBy = Array.isArray(detail) ? detail : detail?.apps || detail?.referenced_by;
        return {
          ok: false,
          referencedBy: Array.isArray(referencedBy) ? (referencedBy as SkillReference[]) : [],
        };
      }
      console.error("Delete skill error:", error);
      toast.error(t("deleteFailed"));
      return { ok: false };
    }
  };

  return {
    skills: unwrapSkillList(data),
    loading: isLoading,
    error,
    createSkill,
    deleteSkill,
    refresh: mutate,
  };
};

// 单个 Skill 详情 + 草稿保存 / 发布
export const useSkill = (skillId: number | null, accessScope: string | null = "legacy") => {
  const t = useTranslations("skills");
  const invalidateDiagnostics = useInvalidateAppSkillDiagnostics();
  const url = skillId ? `/api/v1/skills/${skillId}` : null;

  const key = url && accessScope ? [url, accessScope] as const : null;
  const { data, error, isLoading, mutate } = useSWR<Skill>(key, ([url]: readonly [string, string]) => fetcher(url), {
    revalidateOnFocus: false,
    keepPreviousData: false,
  });

  const saveDraft = async (payload: SkillPayload): Promise<Skill | null> => {
    if (!skillId) return null;
    try {
      const res = await axios.put(`/api/v1/skills/${skillId}`, payload);
      toast.success(t("draftSaved"));
      mutate();
      // requires 是不分草稿/发布的单列，存下去立刻改变所有绑定应用的生效判定
      invalidateDiagnostics();
      return res.data;
    } catch (error: any) {
      console.error("Save skill draft error:", error);
      return null;
    }
  };

  /**
   * 迁移到另一个租户。**独立于草稿保存，也不走审核** —— 改的是归属不是内容，
   * 已发布的 skill 迁完还是那份内容，退回草稿重审只会让线上少一个能用的技能。
   *
   * 后端 409（目标租户重名）/ 403（非超管）的 detail 直接透给用户：那两句话本身
   * 就说清了下一步该干什么（"先改名再迁移"），比一句通用的"操作失败"有用得多。
   */
  const transferTenant = async (tenantId: number): Promise<boolean> => {
    if (!skillId) return false;
    try {
      await axios.put(`/api/v1/skills/${skillId}/tenant`, { owner_tenant_id: tenantId });
      toast.success("已迁移到新租户");
      mutate();
      return true;
    } catch (error: any) {
      const detail = error.response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : "迁移失败");
      return false;
    }
  };

  const publish = async (): Promise<boolean> => {
    if (!skillId) return false;
    try {
      await axios.post(`/api/v1/skills/${skillId}/publish`);
      toast.success(t("publishSuccess"));
      mutate();
      // 首次发布让该 skill 进入诊断覆盖集（后端只统计有 published_content 的绑定）
      invalidateDiagnostics();
      return true;
    } catch (error: any) {
      console.error("Publish skill error:", error);
      return false;
    }
  };

  // 普通用户：提交审核（draft/rejected → pending_review）
  const submitReview = async (): Promise<boolean> => {
    if (!skillId) return false;
    try {
      await axios.post(`/api/v1/skills/${skillId}/submit-review`);
      toast.success(t("submitReviewSuccess"));
      mutate();
      return true;
    } catch (error: any) {
      console.error("Submit skill review error:", error);
      return false;
    }
  };

  // 草稿 vs 已发布对照
  const fetchDiff = async (): Promise<SkillDiff | null> => {
    if (!key || data?.can_view_content !== true) return null;
    try {
      const res = await axios.get(`/api/v1/skills/${skillId}/diff`);
      const data = res.data as Partial<SkillDiff> | undefined;
      return { draft: data?.draft ?? "", published: data?.published ?? null };
    } catch (error: any) {
      console.error("Fetch skill diff error:", error);
      return null;
    }
  };

  const exportMarkdown = async (): Promise<string | null> => {
    if (!key || data?.can_view_content !== true) return null;
    try {
      const res = await axios.get(`/api/v1/skills/${skillId}/export`, {
        responseType: "text",
        transformResponse: [(data) => data],
      });
      return res.data as string;
    } catch (error: any) {
      console.error("Export skill error:", error);
      return null;
    }
  };

  return {
    skill: key ? data : undefined,
    loading: isLoading,
    error,
    saveDraft,
    transferTenant,
    publish,
    submitReview,
    fetchDiff,
    exportMarkdown,
    refresh: mutate,
  };
};
