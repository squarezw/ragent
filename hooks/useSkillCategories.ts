import useSWR from "swr";
import { useLocale } from "next-intl";
import axios from "@/lib/axios";

export interface SkillCategory {
  key: string;
  label: Record<string, string>;
}

export interface SkillCatalog {
  categories: SkillCategory[];
  fallback: string;
}

export const skillCategoriesUrl = "/api/v1/skills/categories";
export function useSkillCategories() {
  const locale = useLocale();
  const { data, isLoading, error, mutate } = useSWR<SkillCatalog>(
    skillCategoriesUrl,
    async (url: string) => (await axios.get(url)).data,
    { revalidateOnFocus: false }
  );
  const labelOf = (key: string) => {
    const label = data?.categories.find((c) => c.key === key)?.label;
    if (!label) return key;
    return label[locale] || label["zh-CN"] || Object.values(label)[0] || key;
  };
  return {
    categories: data?.categories ?? [],
    fallback: data?.fallback ?? "",
    labelOf,
    loading: isLoading,
    error,
    mutate,
  };
}
