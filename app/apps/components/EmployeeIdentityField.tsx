"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import axios from "@/lib/axios";
import { toast } from "sonner";
import AppAvatar from "./AppAvatar";
import AppAvatarPicker from "./AppAvatarPicker";

type Field = "name" | "description" | "avatar_url";

export default function EmployeeIdentityField({ app, field, editable, onSaved }: {
  app: { id: number; name: string; description: string; avatar_url?: string | null };
  field: Field;
  editable: boolean;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("apps");
  const tc = useTranslations("common");
  const value = app[field] ?? "";
  const label = t(field === "name" ? "appName" : field === "description" ? "appDesc" : "avatar");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const display = field === "avatar_url" ? <AppAvatar src={value} name={app.name} size={44} /> :
    field === "name" ? <span className="break-words font-semibold">{app.name}</span> :
    <span className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{value || (editable ? t("appDescPlaceholder") : "")}</span>;

  async function save() {
    if (!editable || busy.current || (field === "name" && !draft.trim())) return;
    busy.current = true;
    setPending(true);
    try {
      await axios.put(`/api/v1/apps/${app.id}`, { [field]: field === "name" ? draft.trim() : draft });
      setOpen(false);
      await onSaved();
      toast.success(t("appUpdated"));
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: string } } }).response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : t("operationFailed"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  if (!editable) return display;
  const buttons = <>
    <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setOpen(false)}>{tc("cancel")}</Button>
    <Button type="submit" size="sm" disabled={pending || draft === value || (field === "name" && !draft.trim())}>{tc("save")}</Button>
  </>;
  const trigger = (
    <button type="button" title={`${tc("edit")} · ${label}`} aria-label={`${tc("edit")} · ${label}`}
      className="group inline-flex max-w-full items-center gap-1.5 rounded text-left hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      onClick={() => { setDraft(value); setOpen(true); }}>
      {display}
      <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
    </button>
  );
  const submit = (event: React.FormEvent) => { event.preventDefault(); void save(); };
  if (field !== "avatar_url") {
    if (!open) return trigger;
    return <form onSubmit={submit} className="grid w-full min-w-0 gap-2"
      onKeyDown={event => { if (event.key === "Escape" && !busy.current) setOpen(false); }}>
      {field === "name" ?
        <Input autoFocus aria-label={label} disabled={pending} value={draft} onChange={e => setDraft(e.target.value)} /> :
        <Textarea autoFocus aria-label={label} disabled={pending} rows={3} value={draft} onChange={e => setDraft(e.target.value)} />}
      <div className="flex gap-2">{buttons}</div>
    </form>;
  }
  return <>
    {trigger}
    <Dialog open={open} onOpenChange={next => { if (!busy.current) setOpen(next); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{label}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <AppAvatarPicker name={app.name} value={draft} onChange={setDraft} />
          <DialogFooter>{buttons}</DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
