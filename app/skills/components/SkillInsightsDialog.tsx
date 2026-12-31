"use client";

import { Loader2, Star } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import axios from "@/lib/axios";
import type { Skill, SkillInsights } from "@/types/skill";

interface Props {
  skill: Pick<Skill, "id" | "display_name" | "name">;
  onClose: () => void;
  onFavoriteChange: () => void;
}

function CallTrend({ trend }: Pick<SkillInsights, "trend">) {
  const t = useTranslations("skills");
  if (!trend.some((day) => day.count > 0)) {
    return (
      <figure className="rounded-lg border p-4">
        <figcaption className="text-sm font-medium">{t("callTrend")}</figcaption>
        <p className="py-6 text-center text-sm text-muted-foreground">{t("noRecentCalls")}</p>
      </figure>
    );
  }
  const numbers = Intl.NumberFormat(undefined, { notation: "compact" });
  const peak = Math.max(1, ...trend.map((day) => day.count));
  return (
    <figure className="rounded-lg border p-4">
      <figcaption className="text-sm font-medium">{t("callTrend")}</figcaption>
      <ol className="mt-3 flex h-32 items-end gap-1 border-b">
        {trend.map(({ date, count }, index) => {
          const label = t("dailyCalls", { date, count });
          return (
            <li
              key={date}
              title={label}
              className="flex min-w-0 flex-1 flex-col items-center justify-end"
            >
              <span className="sr-only">{label}</span>
              <span aria-hidden className="text-[10px] tabular-nums text-muted-foreground">
                {count === peak || (count > 0 && index === trend.length - 1)
                  ? numbers.format(count)
                  : ""}
              </span>
              <div
                className="w-full max-w-5 rounded-t-sm bg-primary"
                style={{ height: count ? Math.max(2, (100 * count) / peak) : 0 }}
              />
            </li>
          );
        })}
      </ol>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>{trend[0]?.date}</span>
        <span>{trend.at(-1)?.date}</span>
      </div>
    </figure>
  );
}

export default function SkillInsightsDialog({ skill, onClose, onFavoriteChange }: Props) {
  const t = useTranslations("skills");
  const tc = useTranslations("common");
  const [data, setData] = useState<SkillInsights | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const base = `/api/v1/skills/${skill.id}`;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(false);
    axios
      .get<SkillInsights>(`${base}/insights`, { signal, suppressErrorToast: true })
      .then(({ data }) => {
        if (!signal.aborted) setData(data);
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [base, attempt]);

  async function toggleFavorite() {
    if (!data || saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      const result = await axios.put<{ is_favorite: boolean }>(
        `${base}/favorite`,
        { is_favorite: !data.is_favorite },
        { suppressErrorToast: true }
      );
      setData({ ...data, is_favorite: result.data.is_favorite });
      onFavoriteChange();
    } catch {
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        style={{
          width: "min(92vw, 32rem)",
          maxHeight: "90dvh",
          gridTemplateColumns: "minmax(0, 1fr)",
        }}
        className="gap-5 overflow-y-auto"
      >
        <DialogHeader className="min-w-0 pr-6">
          <DialogTitle style={{ overflowWrap: "anywhere" }} className="leading-snug">
            {skill.display_name || skill.name}
          </DialogTitle>
          <DialogDescription>{t("callExplanation")}</DialogDescription>
        </DialogHeader>
        {failed ? (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm">
            {t("insightsError")}
            <Button variant="outline" onClick={() => setAttempt(attempt + 1)}>
              {t("creatorChatRetry")}
            </Button>
          </div>
        ) : !data ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-10 text-muted-foreground"
          >
            <Loader2 className="h-4 w-4 animate-spin" />
            {tc("loading")}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm text-muted-foreground">{t("callTotal")}</p>
                <p className="text-3xl font-semibold tabular-nums">
                  {data.total_calls.toLocaleString()}
                </p>
              </div>
              <Button
                variant="outline"
                aria-pressed={data.is_favorite}
                disabled={saving}
                onClick={toggleFavorite}
              >
                <Star
                  className={
                    data.is_favorite ? "mr-2 h-4 w-4 fill-current text-primary" : "mr-2 h-4 w-4"
                  }
                />
                {data.is_favorite ? t("removeFavorite") : t("addFavorite")}
              </Button>
            </div>
            {saveFailed && (
              <p role="alert" className="text-sm text-destructive">
                {t("favoriteError")}
              </p>
            )}
            <CallTrend trend={data.trend} />
            <section className="min-w-0 space-y-2 text-sm">
              <h3 className="font-medium">
                {t("linkedEmployees", { count: data.apps.length + data.hidden_app_count })}
              </h3>
              {data.apps.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {data.apps.map((app) => (
                    <li key={app.id} className="min-w-0">
                      <Link
                        href={`/apps/${app.id}`}
                        className="block break-words rounded-md bg-muted px-2 py-1 text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {app.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {data.hidden_app_count > 0 ? (
                <p className="text-muted-foreground">
                  {t("hiddenEmployees", { count: data.hidden_app_count })}
                </p>
              ) : (
                data.apps.length === 0 && (
                  <p className="text-muted-foreground">{t("noEmployees")}</p>
                )
              )}
            </section>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
