"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import axios from "@/lib/axios";
import { terminalRun } from "@/lib/chatRun";
import { useChatRun } from "@/hooks/useChatRun";

const lookupMessage = {
  loading: "creatorChatLoading",
  empty: "creatorChatEmpty",
  error: "creatorChatError",
} as const;

const lookupPath = "/api/apps/simple";

type Employee = { id: number; name: string };
type Turn = { question: string; answer: string; failed?: boolean };

export default function SkillCreatorDialog({ disabled }: { disabled: boolean }) {
  const t = useTranslations("skills");
  const [open, setOpen] = useState(false);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [lookup, setLookup] = useState<"loading" | "empty" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const { start, subscribe, connection, chatId } = useChatRun({ persist: false });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!open || employee) return;
    const controller = new AbortController();
    setLookup("loading");
    axios
      .get(lookupPath, {
        params: { skill_creator_only: true, limit: 1 },
        signal: controller.signal,
        suppressErrorToast: true,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (data?.skill_creator_only !== true || !Array.isArray(data.items)) throw new Error();
        if (!data.items.length) return setLookup("empty");
        const app = data.items[0];
        if (!Number.isSafeInteger(app?.id) || app.id < 1 || typeof app.name !== "string")
          throw new Error();
        setEmployee({ id: app.id, name: app.name });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLookup("error");
      });
    return () => controller.abort();
  }, [open, employee, attempt]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, open]);

  async function send() {
    const question = input.trim();
    if (!employee || !question || locked.current) return;
    locked.current = true;
    setBusy(true);
    setSendError(false);
    setInput("");
    const index = turns.length;
    setTurns((previous) => [...previous, { question, answer: "" }]);
    try {
      const run = await start(chatId ? question : t("creatorChatFirstTurn", { question }), [], {
        app_id: employee.id,
        datasetId: undefined,
      });
      if (!mounted.current) return;
      subscribe(run, (next) => {
        setTurns((previous) =>
          previous.map((turn, i) =>
            i === index
              ? {
                  ...turn,
                  answer: next.answer,
                  failed: terminalRun(next.status) && next.status !== "completed",
                }
              : turn
          )
        );
        if (terminalRun(next.status)) {
          locked.current = false;
          setBusy(false);
        }
      });
    } catch {
      if (!mounted.current) return;
      setTurns((previous) => previous.slice(0, index));
      setInput(question);
      setSendError(true);
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled}>
          {t("creatorChatTitle")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("creatorChatTitle")}</DialogTitle>
          <DialogDescription>
            {employee
              ? t("creatorChatWithEmployee", { name: employee.name })
              : t("creatorChatDescription")}
          </DialogDescription>
        </DialogHeader>
        {employee ? (
          <>
            <div
              ref={log}
              role="log"
              aria-label={t("creatorChatHistory")}
              className="max-h-[45dvh] space-y-4 overflow-y-auto"
            >
              {turns.map((turn, i) => (
                <div key={i} className="space-y-2">
                  <p className="ml-auto w-fit max-w-[90%] whitespace-pre-wrap break-words rounded-lg bg-muted p-3">
                    {turn.question}
                  </p>
                  {turn.answer && <MarkdownRenderer content={turn.answer} />}
                  {turn.failed && (
                    <p role="alert" className="text-destructive">
                      {t("creatorChatTurnFailed")}
                    </p>
                  )}
                </div>
              ))}
            </div>
            {busy && (
              <p role="status" className="text-sm text-muted-foreground">
                {t(
                  connection === "reconnecting" ? "creatorChatReconnecting" : "creatorChatWorking"
                )}
              </p>
            )}
            {sendError && (
              <p role="alert" className="text-destructive">
                {t("creatorChatSendError")}
              </p>
            )}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
              className="space-y-2"
            >
              <Textarea
                aria-label={t("creatorChatPrompt")}
                placeholder={t("creatorChatPrompt")}
                value={input}
                disabled={busy}
                onChange={(event) => setInput(event.target.value)}
              />
              <Button type="submit" disabled={busy || !input.trim()}>
                {t("creatorChatSend")}
              </Button>
            </form>
          </>
        ) : (
          <div className="space-y-2">
            <p role="status">
              {t(lookupMessage[lookup])}
            </p>
            {lookup !== "loading" && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setAttempt((value) => value + 1)}
              >
                {t("creatorChatRetry")}
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
