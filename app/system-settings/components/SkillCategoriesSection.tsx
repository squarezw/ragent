"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  skillCategoriesUrl,
  type SkillCatalog,
  type SkillCategory,
  useSkillCategories,
} from "@/hooks/useSkillCategories";
import { getApiErrorMessage } from "@/lib/apiError";
import axios from "@/lib/axios";
import { CollapsibleCard } from "./CollapsibleCard";

export function SkillCategoriesSection() {
  const settings = useTranslations("systemSettings");
  const common = useTranslations("common");
  const { categories, fallback, loading, error, mutate } = useSkillCategories();
  const [draft, setDraft] = useState<SkillCategory[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");
  const rows = draft ?? categories;
  const dirty = JSON.stringify(rows) !== JSON.stringify(categories);

  function edit(next: SkillCategory[] | null) {
    setDraft(next);
    setFailure("");
  }

  function move(index: number, delta: number) {
    const next = [...rows];
    const dest = index + delta;
    [next[index], next[dest]] = [next[dest], next[index]];
    edit(next);
  }

  function add() {
    const key =
      "cat-" +
      Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) =>
        n.toString(16).padStart(8, "0")
      ).join("");
    edit([...rows, { key, label: { "zh-CN": "", en: "" } }]);
  }

  async function save() {
    const normalized = rows.map(({ key, label }) => {
      const zh = label["zh-CN"]?.trim() || "";
      return { key, label: { "zh-CN": zh, en: label.en?.trim() || zh } };
    });
    for (const locale of ["zh-CN", "en"] as const) {
      const names = normalized.map((row) => row.label[locale].toLowerCase());
      if (names.includes("")) return setFailure(settings("skillCategoriesRequired"));
      if (names.includes("全部") || names.includes("all"))
        return setFailure(settings("skillCategoriesReserved"));
      if (new Set(names).size !== names.length)
        return setFailure(settings("skillCategoriesDuplicate"));
    }
    setSaving(true);
    setFailure("");
    try {
      const response = await axios.put<SkillCatalog>(skillCategoriesUrl, {
        categories: normalized,
        fallback,
      });
      await mutate(response.data, { revalidate: false });
      setDraft(null);
      toast.success(settings("settingsSaved"));
    } catch (err) {
      setFailure(getApiErrorMessage(err, settings("skillCategoriesSaveFailed")));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p role="status">{common("loading")}</p>;
  if (error && !fallback)
    return (
      <div role="alert">
        {settings("loadFailed")}{" "}
        <Button variant="outline" onClick={() => void mutate()}>
          {settings("skillCategoriesRetry")}
        </Button>
      </div>
    );

  return (
    <CollapsibleCard
      icon={null}
      title={settings("skillCategoriesTitle")}
      description={settings("skillCategoriesDescription")}
    >
      <fieldset
        className="min-w-0 space-y-3"
        disabled={saving}
        data-workspace-dirty={dirty || undefined}
      >
        {rows.map(({ key, label }, index) => (
          <div key={key} className="flex flex-wrap items-end gap-2 border-b pb-3">
            {(["zh-CN", "en"] as const).map((locale) => (
              <label
                key={locale}
                htmlFor={`skill-category-${key}-${locale}`}
                className="min-w-0 basis-44 flex-1 space-y-1 text-xs text-muted-foreground"
              >
                <span>
                  {locale === "zh-CN"
                    ? settings("skillCategoriesChinese")
                    : settings("skillCategoriesEnglish")}
                </span>
                <Input
                  id={`skill-category-${key}-${locale}`}
                  className="text-foreground"
                  maxLength={64}
                  value={label[locale] ?? ""}
                  onChange={(event) => {
                    const next = [...rows];
                    next[index] = { key, label: { ...label, [locale]: event.target.value } };
                    edit(next);
                  }}
                />
              </label>
            ))}
            <div className="flex items-center gap-1">
              {key === fallback && (
                <Badge variant="secondary">{settings("skillCategoriesDefault")}</Badge>
              )}
              <Button
                variant="ghost"
                size="icon"
                title={settings("skillCategoriesUp")}
                aria-label={settings("skillCategoriesUp")}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <ArrowUp size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title={settings("skillCategoriesDown")}
                aria-label={settings("skillCategoriesDown")}
                disabled={index === rows.length - 1}
                onClick={() => move(index, 1)}
              >
                <ArrowDown size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-destructive"
                title={common("delete")}
                aria-label={common("delete")}
                disabled={key === fallback}
                onClick={() => edit(rows.filter((row) => row.key !== key))}
              >
                <Trash2 size={16} />
              </Button>
            </div>
          </div>
        ))}
        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={add}>
            <Plus size={16} />
            {settings("skillCategoriesAdd")}
          </Button>
          <Button
            size="sm"
            className="ml-auto"
            variant="ghost"
            disabled={!dirty}
            onClick={() => edit(null)}
          >
            {common("cancel")}
          </Button>
          <Button size="sm" disabled={!dirty || !fallback} onClick={save}>
            {saving ? settings("saving") : common("save")}
          </Button>
        </div>
      </fieldset>
    </CollapsibleCard>
  );
}
