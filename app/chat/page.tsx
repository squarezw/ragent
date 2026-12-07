"use client";
import { workspaceUrl } from "@/lib/workspaceBrowser";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { parseWorkspaceBindingWarning } from "@/lib/chatSse";
import type { ToolStep } from "./components/ToolActivity";
import KnowledgeWriteCard from "./components/KnowledgeWriteCard";
import type { KnowledgeWriteConfirmation } from "@/lib/knowledgeWrite";
import WelcomeView from "@/app/chat/components/WelcomeView";
import ChatInputComposite from "@/app/chat/components/ChatInputComposite";
import MessageList from "@/app/chat/components/MessageList";
import ReferencesDialog from "@/app/chat/components/ReferencesDialog";
import ResourcePreviewPanel from "@/app/chat/components/ResourcePreviewPanel";
import { FilePreviewDialog } from "@/components/FilePreviewDialog";
import { useChatSegments } from "@/hooks/useChatSegments";
import { useChatRun, chatRunStorageKey } from "@/hooks/useChatRun";
import { useStreamingText } from "@/hooks/useStreamingText";
import { chatAdmissionNotice } from "@/lib/qaBusinessError";
import { terminalRun, chatRunFailureNotice } from "@/lib/chatRun";
import type { ChatRunSnapshot } from "@/types/chat-run";
import { parseKnowledgeWriteConfirmation } from "@/lib/knowledgeWrite";
import { normalizeTurnUsage } from "@/types/token-usage";
import { useWorkspace } from "@/app/components/WorkspaceProvider";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useChatSession } from "@/hooks/useChatSession";
import { useDatasets } from "@/hooks/useDatasets";
import { useOrganization } from "@/hooks/useOrganization";
import { useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { useVoiceConversation } from "@/hooks/useVoiceConversation";
import { VoiceConversationPanel } from "./components/VoiceConversationPanel";
import type { PlaybackBoundary } from "@/lib/voicePlayback";
import { useSpeechToText } from "@/hooks/useSpeechToText";
import axios from "@/lib/axios";
import { useFileAttachments } from "@/app/chat/hooks/useFileAttachments";
import { useAppDatasets } from "@/app/chat/hooks/useAppDatasets";
import { useMessageScroll } from "@/app/chat/hooks/useMessageScroll";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Attachment } from "./hooks/useFileAttachments";
import type { TurnUsage } from "@/types/token-usage";
import { getFileDownloadUrl } from "@/lib/fileApi";
import { getFileUrl } from "@/lib/ossUpload";
import type { SessionAttachment } from "@/lib/sessionAttachments";
import {
  downloadChatLink,
  attachmentPreviewResource,
  type PreviewResource,
} from "@/lib/chatResourcePreview";

import { turnArtifacts, type ChatTurnArtifact } from "@/lib/chatTurnArtifacts";

function currentViewUrl(session: string | null) {
  return session ? `/chat?session_id=${encodeURIComponent(session)}` : "/chat?new=1";
}

function getTabValue(key: string) {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

function saveTabValue(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* Private browsing or storage quota. The current input remains editable. */ }
}

function projectToolSteps(steps: ChatRunSnapshot["tool_steps"], updatedAt: string): ToolStep[] {
  return steps.map((step, index) => ({
    id: typeof step.tool_call_id === "string" ? step.tool_call_id : index,
    toolCallId: typeof step.tool_call_id === "string" ? step.tool_call_id : undefined,
    label: String(step.display_name || step.skill || step.name || ""),
    purpose: typeof step.purpose === "string" ? step.purpose : undefined,
    detail: typeof step.detail === "string" ? step.detail : undefined,
    errorSummary: step.name === "execute_skill" && step.phase === "finished" && step.ok === false && typeof step.error_summary === "string" ? step.error_summary : undefined,
    startedAt: Date.parse(String(step.started_at || updatedAt)) || 0,
    endedAt: step.ended_at ? Date.parse(String(step.ended_at)) : undefined,
    ok: step.phase === "finished" ? step.ok !== false : undefined,
  }));
}

interface Submission {
  id: string;
  session: string | null;
  scope: string;
  question: string;
  attachments: Attachment[];
  datasets: string[];
  params: Record<string, unknown>;
}

interface Message {
  submissionId?: string;
  appId?: number | null;
  toolSteps?: ToolStep[];
  skillArtifacts?: ChatTurnArtifact[];
  voice?: boolean;
  heardChars?: number;
  role: "user" | "assistant";
  content: string;
  error?: string;
  reference?:
    | string
    | { id?: number; originalname: string; path: string; mimetype?: string }
    | { id?: number; originalname: string; path: string; mimetype?: string }[];
  segment_ids?: number[];
  detail_id?: number;
  usage?: TurnUsage;
  attachments?: Attachment[];
}

function toHistoryAttachments(raw: SessionAttachment[] | undefined): Attachment[] | undefined {
  if (!raw || raw.length === 0) return undefined;
  return raw.map((attachment) => ({
    filename: attachment.filename,
    type: attachment.contentType || "File",
    content: "",
    url: getFileUrl(attachment.objectKey),
    objectKey: attachment.objectKey,
    size: attachment.size,
  }));
}

export default function ChatPage() {
  const t = useTranslations("chat");
  const { sendFeedback } = useChatSession();
  const { start, subscribe, detach, stop, active, snapshot, setChatId, connection } = useChatRun();
  const workspace = useWorkspace();
  const { user } = useCurrentUser();
  const runRef = useRef<ChatRunSnapshot | null>(null);
  const [runStatus, setRunStatus] = useState<ChatRunSnapshot["status"] | null>(null);
  const [stopPending, setStopPending] = useState(false);
  const [stopFailed, setStopFailed] = useState(false);
  const restoreEntry = useRef("");
  const pendingRestoredApp = useRef<string | null>(null);

  const { datasets } = useDatasets();
  const { organizedDatasets, loading: orgLoading } = useOrganization();
  const { segments, segmentsLoading, fetchSegments, resetSegments } = useChatSegments();

  // Local state
  const [messages, setMessages] = useState<Message[]>([]);
  const [capacityFailures, setCapacityFailures] = useState<Submission[]>([]);
  const [input, showInput] = useState("");
  const selectedSession = useRef<string | null>(null);
  const lastDraft = useRef("");
  const scope = `ragent:chat-view:${user?.id}:${workspace.enabled ? workspace.tenant?.id : user?.tenant_id}`;
  const draftKey = (session: string | null) => `${scope}:draft:${session ?? "new"}`;
  function displayDraft(value: string) {
    lastDraft.current = value;
    showInput(value);
  }
  function setInput(next: string | ((previous: string) => string)) {
    const value = typeof next === "function" ? next(lastDraft.current) : next;
    saveTabValue(draftKey(selectedSession.current), value);
    displayDraft(value);
  }
  function selectView(session: string | null) {
    selectedSession.current = session;
    saveTabValue(scope, session ?? "new");
    displayDraft(getTabValue(draftKey(session)) ?? "");
    window.dispatchEvent(new CustomEvent("ragent:chat-session-changed", { detail: { sessionId: session } }));
  }
  function moveNewDraft(session: string) {
    const draft = getTabValue(draftKey(null));
    if (!draft) return;
    saveTabValue(draftKey(session), draft);
    saveTabValue(draftKey(null), "");
  }
  const [loading, setLoading] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const conversationVersion = useRef(0);
  const focusInput = useCallback(() => {
    if (window.matchMedia?.("(pointer: coarse)").matches) return;
    chatContainerRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  }, []);

  const [enableWebSearch] = useState(false);
  const [streamingMessage, setStreamingMessage] = useState<string>("");
  const [streamingAppId, setStreamingAppId] = useState<number | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  // In-flight tool indicator driven by `event: tool_status` SSE frames.
  // `label` prefers the skill name over the raw tool name.
  // 本轮的工具调用列表。此前每来一帧就整个替换 —— 一轮调了五个工具只看得到
  // 第五个，前四个不留痕迹。帧一直都在，是界面把它们丢了。
  const [toolSteps, setToolSteps] = useState<ToolStep[]>([]);
  const [knowledgeWrites, setKnowledgeWrites] = useState<KnowledgeWriteConfirmation[]>([]);

  const [referencesDialogOpen, setReferencesDialogOpen] = useState(false);
  const [currentMessageIndex, setCurrentMessageIndex] = useState<number>(-1);
  const [loadingHistorySession, setLoadingHistorySession] = useState(false);
  const [previewResource, setPreviewResource] = useState<PreviewResource | null>(null);

  // Custom hooks
  const {
    attachments,
    pendingAttachments,
    resetAttachments,
    setAttachments,
    uploading,
    fileInputRef,
    previewFile,
    setPreviewFile,
    handleFileSelect,
    handleFileDrop,
    removeAttachment,
    handlePreviewAttachment,
  } = useFileAttachments();

  const {
    apps,
    appsLoading,
    selectedAppId,
    selectedDatasetIds,
    appDatasets,
    appDatasetIds,
    optionalDatasetSelections,
    handleAppSelect,
    handleDatasetToggle,
    handleClearDatasets,
    operationTenantId,
  } = useAppDatasets();

  // biome-ignore lint/correctness/useExhaustiveDependencies: actor/workspace identity is the isolation boundary.
  useEffect(() => {
    conversationVersion.current += 1;
    detach();
    pendingRestoredApp.current = null;
    runRef.current = null;
    setRunStatus(null);
    setStopPending(false);
    setStopFailed(false);
    setMessages([]);
    setStreamingMessage("");
    setToolSteps([]);
    setChatId(null);
    resetAttachments();
    setPreviewFile(null);
    setPreviewResource(null);
    setCapacityFailures([]);
    selectedSession.current = null;
    displayDraft("");
    setKnowledgeWrites([]);
    setLoading(false);
    setLoadingHistorySession(false);
    setIsStreaming(false);
    return () => {
      conversationVersion.current++;
      selectedSession.current = null;
    };
  }, [operationTenantId, user?.id, detach, setChatId, resetAttachments, setPreviewFile]);

  const visibleStreamingMessage = useStreamingText(
    streamingMessage,
    isStreaming,
    runRef.current?.run_id ?? null
  );
  const { messagesContainerRef, messagesEndRef, scrollToBottom, showJumpToLatest } =
    useMessageScroll(selectedSession.current ? `${scope}:scroll:${selectedSession.current}` : null);

  const admissionPending = useRef(false);
  const voiceTurn = useRef<{ run: string | null; interrupted: boolean } | null>(null);
  const boundary = useRef<PlaybackBoundary | null>(null);
  const pendingQuestion = useRef("");
  const [streamingVoice, setStreamingVoice] = useState(false);
  const call = useVoiceConversation({
    awaitingReply: () => admissionPending.current || !!(runRef.current && !terminalRun(runRef.current.status)),
    onError: key => toast.error(t(key)),
    onText: text => {
      pendingQuestion.current = text;
      deliverPendingQuestion();
    },
    onInterrupt: heard => {
      const turn = voiceTurn.current;
      if (!turn || turn.interrupted) return;
      turn.interrupted = true;
      const mark = heard ?? (turn.run && !terminalRun(runRef.current?.status ?? "queued")
        ? { run_id: turn.run, heard_chars: 0 } : undefined);
      if (mark) savePlaybackBoundary(mark);
      if (turn.run && runRef.current?.run_id === turn.run && !terminalRun(runRef.current.status))
        void handleStop();
    },
  });
  const currentCall = useRef(call);
  currentCall.current = call;

  function savePlaybackBoundary(mark: PlaybackBoundary) {
    boundary.current = mark;
    void axios.post(`/api/chat/turns/${encodeURIComponent(mark.run_id)}/playback`, { heard_chars: mark.heard_chars })
      .catch(() => { /* The subsequent turn also carries the same validated boundary. */ });
    const run = runRef.current;
    if (run?.run_id === mark.run_id) {
      setMessages(previous => previous.map(m => m.role === "assistant" && m.detail_id === run.detail_id
        ? { ...m, heardChars: mark.heard_chars } : m));
    }
  }
  function deliverPendingQuestion() {
    if (!pendingQuestion.current || !currentCall.current.active || admissionPending.current ||
        (runRef.current && !terminalRun(runRef.current.status))) return;
    const question = pendingQuestion.current;
    pendingQuestion.current = "";
    void sendQuestion(question, true);
  }
  const deliverRef = useRef(deliverPendingQuestion);
  deliverRef.current = deliverPendingQuestion;
  const exitCall = useCallback(() => {
    pendingQuestion.current = "";
    currentCall.current.exit();
  }, []);
  useEffect(() => {
    if (!call.active) pendingQuestion.current = "";
  }, [call.active]);
  useEffect(() => {
    exitCall();
    voiceTurn.current = null;
    boundary.current = null;
    admissionPending.current = false;
  }, [operationTenantId, user?.id, exitCall]);

  // Voice input
  const voiceMaxSeconds = 15;

  const { status: sttStatus, transcribe, cancel: cancelTranscription } = useSpeechToText({
    onResult: (text) => {
      setInput((prev) => (prev ? prev + " " + text : text));
    },
    onError: (error) => {
      alert(t("voiceRecognitionFailed"));
      console.error("[STT] Error:", error);
    },
  });

  const {
    level: voiceLevel,
    status: voiceStatus,
    secondsElapsed: voiceSecondsElapsed,
    startRecording,
    stopRecording,
    cancelRecording,
  } = useVoiceRecorder({
    maxSeconds: voiceMaxSeconds,
    onRecordingComplete: (blob) => {
      transcribe(blob);
    },
    onError: (error) => {
      if (error.message === "NotAllowedError") {
        alert(t("micPermissionDenied"));
      } else if (error.message === "NotFoundError") {
        alert(t("micNotFound"));
      } else {
        alert(t("voiceRecordingFailed"));
      }
      console.error("[Voice] Error:", error);
    },
  });

  // Initialize default dataset selection
  const hasInitializedDatasets = useRef(false);
  useEffect(() => {
    if (datasets.length > 0 && !hasInitializedDatasets.current) {
      hasInitializedDatasets.current = true;

      const savedDatasetIds = localStorage.getItem("selectedDatasetIds");
      if (savedDatasetIds) {
        try {
          const ids = JSON.parse(savedDatasetIds);
          if (Array.isArray(ids) && ids.length > 0) {
            const validIds = ids.filter((id) => datasets.find((d) => d.id === id));
            if (validIds.length > 0) {
              return;
            }
          }
        } catch (e) {
          console.error("Failed to parse saved dataset IDs:", e);
        }
      }
    }
  }, [datasets]);

  useEffect(() => {
    focusInput();
    return () => {
      conversationVersion.current += 1;
      detach();
    };
  }, [focusInput, detach]);

  // Detach the displayed run; it continues on the server. Invalidate callbacks before
  // releasing voice resources so leaving the call cannot stop the background turn.
  function resetConversationView() {
    conversationVersion.current += 1;
    voiceTurn.current = null;
    exitCall();
    boundary.current = null;
    admissionPending.current = false;
    detach();
    cancelRecording();
    cancelTranscription();
    resetAttachments();
    resetSegments();
    setPreviewFile(null);
    setPreviewResource(null);
    setKnowledgeWrites([]);
    setLoading(false);
    setLoadingHistorySession(false);
    setReferencesDialogOpen(false);
    setCurrentMessageIndex(-1);
    setMessages([]);
    setStreamingMessage("");
    setIsStreaming(false);
    setToolSteps([]);
    pendingRestoredApp.current = null;
    runRef.current = null;
    setRunStatus(null);
    setStopPending(false);
    setStopFailed(false);
    setChatId(null);
  }

  function startNewConversation(push = true) {
    resetConversationView();
    selectView(null);
    if (push && window.location.search !== "?new=1") window.history.pushState({ ragentChatScope: scope }, "", currentViewUrl(null));
    else window.history.replaceState({ ragentChatScope: scope }, "", currentViewUrl(null));
    saveTabValue(`${chatRunStorageKey()}:pending`, "");
    requestAnimationFrame(focusInput);
  }

  const attachRun = (run: ChatRunSnapshot, version: number) => {
    const isCurrent = () => version === conversationVersion.current;
    subscribe(
      run,
      (next) => {
        if (!isCurrent()) return;
        const previous = runRef.current;
        runRef.current = next;
        if (selectedSession.current !== next.session_id) {
          if (!selectedSession.current) moveNewDraft(next.session_id);
          selectView(next.session_id);
          window.history.replaceState({ ragentChatScope: scope }, "", currentViewUrl(next.session_id));
        }
        if (!previous || terminalRun(previous.status) !== terminalRun(next.status)) {
          window.dispatchEvent(new CustomEvent("ragent:chat-history-refresh", { detail: { runId: next.run_id, sessionId: next.session_id, status: next.status } }));
        }
        setRunStatus(next.status);
        setStreamingAppId(next.app_id);
        setChatId(next.session_id);
        const done = terminalRun(next.status);
        const voice = next.interaction_mode === "voice" || voiceTurn.current?.run === next.run_id;
        setStreamingVoice(voice);
        if (voiceTurn.current?.run === next.run_id && !voiceTurn.current.interrupted) {
          if (next.status === "failed" || next.status === "cancelled" || next.status === "interrupted") {
            currentCall.current.interrupt();
          } else {
            currentCall.current.update(next.run_id, next.answer, done);
          }
        }
        setLoading(!done);
        setIsStreaming(!done);
        setStreamingMessage(done ? "" : next.answer);
        setKnowledgeWrites(
          next.pending_confirmations.flatMap((raw) => {
            const value = parseKnowledgeWriteConfirmation(raw);
            return value ? [value] : [];
          })
        );
        const projectedSteps = projectToolSteps(next.tool_steps, next.updated_at);
        setToolSteps(projectedSteps);
        setMessages((previous) => {
          const messages = previous.filter(
            (message) => !(message.role === "assistant" && message.detail_id === next.detail_id)
          );
          const last = messages[messages.length - 1];
          if (last?.role === "user" && last.detail_id == null)
            messages[messages.length - 1] = { ...last, detail_id: next.detail_id };
          if (!done) return messages;
          const result = next.result ?? {};
          let content = next.answer;
          if ((!voice || boundary.current?.run_id !== next.run_id) && (next.status === "cancelled" || next.status === "interrupted")) {
            const notice =
              next.status === "cancelled" ? t("runCancelled") : t("runInterrupted");
            content = content ? `${content}\n\n${notice}` : notice;
          }
          messages.push({
            role: "assistant",
            appId: next.app_id,
            content,
            toolSteps: projectedSteps,
            voice,
            heardChars: boundary.current?.run_id === next.run_id ? boundary.current.heard_chars : undefined,
            error: next.status === "failed" ? chatRunFailureNotice(next.error, t) : undefined,
            detail_id: next.detail_id,
            skillArtifacts: turnArtifacts(next.session_id, result.skill_artifacts),
            reference: (result.references ?? result.reference) as Message["reference"],
            segment_ids: Array.isArray(result.segment_ids) ? (result.segment_ids as number[]) : [],
            usage: normalizeTurnUsage(next.usage ?? result.usage),
          });
          return messages;
        });
        if (done) {
          queueMicrotask(() => deliverRef.current());
          setStopPending(false);
          setToolSteps([]);
        }
      },
      (event) => {
        if (!isCurrent() || event.event !== "workspace_warning") return;
        // Only the existing safe count parser can turn warnings into UI data.
        const warning = parseWorkspaceBindingWarning(event.data);
        if (warning)
          toast.warning(
            t("workspaceBindingsSkipped", {
              resources: [
                warning.skipped.skills
                  ? t("workspaceSkippedSkills", { count: warning.skipped.skills })
                  : null,
                warning.skipped.tools
                  ? t("workspaceSkippedTools", { count: warning.skipped.tools })
                  : null,
                warning.skipped.datasets
                  ? t("workspaceSkippedDatasets", { count: warning.skipped.datasets })
                  : null,
              ]
                .filter(Boolean)
                .join(t("workspaceBindingSeparator")),
            })
          );
      }
    );
  };

  const handleSend = () => {
    if (!input.trim()) return;
    if (call.active) {
      currentCall.current.interrupt();
      pendingQuestion.current = input.trim();
      setInput("");
      deliverPendingQuestion();
    } else if (!loading) return sendQuestion(input, false);
  };

  async function sendQuestion(value: string, voice: boolean, retry?: Submission) {
    if (admissionPending.current || uploading || loadingHistorySession || !value.trim()) return;
    if (!workspace.ready || !user?.id || !operationTenantId) return;
    if (retry && (loading || retry.scope !== scope || retry.session !== selectedSession.current)) return;
    const version = ++conversationVersion.current;
    const requestScope = chatRunStorageKey();
    const question = value.trim();
    admissionPending.current = true;
    setStreamingAppId(selectedAppId ? Number(selectedAppId) : null);
    const turn = voice ? { run: null as string | null, interrupted: false } : null;
    voiceTurn.current = turn;
    setStreamingVoice(voice);
    const heard = boundary.current;
    const uploaded = retry?.attachments ?? [...attachments];
    const params: Record<string, unknown> = {
      enableWebSearch,
      ...(voice ? { interaction_mode: "voice" } : {}),
      ...(heard ? { previous_voice_turn: heard } : {}),
      attachments: uploaded.length ? uploaded : undefined,
    };
    const datasets = selectedAppId ? appDatasetIds : selectedDatasetIds;
    if (selectedAppId) {
      params.app_id = Number(selectedAppId);
      params.datasetId = optionalDatasetSelections.size ? Array.from(optionalDatasetSelections) : undefined;
    } else if (selectedDatasetIds.length) params.datasetId = selectedDatasetIds;
    const submission = retry ?? {
      id: crypto.randomUUID(), scope, session: selectedSession.current, question, attachments: uploaded,
      datasets, params,
    };
    if (retry) setCapacityFailures(previous => previous.filter(item => item.id !== retry.id));
    setMessages((previous) => [
      ...previous,
      { role: "user", content: question, attachments: uploaded, submissionId: submission.id },
    ]);
    if (!retry) {
      if (!voice) setInput("");
      setAttachments([]);
    }
    setKnowledgeWrites([]);
    setStopFailed(false);
    setLoading(true);
    setIsStreaming(true);
    setStreamingMessage("");
    setToolSteps([]);
    try {
      if (!submission.session) {
        window.history.replaceState({ ragentChatScope: scope, pendingNewRequest: submission.id }, "", currentViewUrl(null));
      }
      const run = await start(question, submission.datasets, submission.params, submission.id);
      if (version !== conversationVersion.current) {
        // The user may have reopened this session before its POST was acknowledged.
        if (requestScope === chatRunStorageKey() && selectedSession.current === run.session_id &&
            !admissionPending.current && !runRef.current) {
          void loadHistoryRef.current(run.session_id, run);
        }
        window.dispatchEvent(new CustomEvent("ragent:chat-history-refresh", { detail: { runId: run.run_id, sessionId: run.session_id, status: run.status } }));
        return;
      }
      admissionPending.current = false;
      if (heard === boundary.current) boundary.current = null;
      if (turn) turn.run = run.run_id;
      attachRun(run, version);
      if (turn?.interrupted) {
        savePlaybackBoundary({ run_id: run.run_id, heard_chars: 0 });
        if (!terminalRun(run.status)) void handleStop();
      }
    } catch (error) {
      const response = (error as { response?: { status: number; data?: { detail?: { code?: string } } } } | null)?.response;
      const atCapacity = !voice && response?.status === 503 && response.data?.detail?.code === "CREDIT_OWNER_CAPACITY";
      // A definitive admission refusal did not create a new session.
      if ((atCapacity || (response && response.status >= 400 && response.status < 500)) &&
          window.history.state?.pendingNewRequest === submission.id) {
        window.history.replaceState({ ragentChatScope: scope }, "", currentViewUrl(null));
      }
      if (atCapacity && requestScope === chatRunStorageKey()) {
        setCapacityFailures(previous => [...previous.filter(item => item.id !== submission.id), submission]);
      }
      if (version !== conversationVersion.current) return;
      admissionPending.current = false;
      queueMicrotask(() => deliverRef.current());
      // Admission was not retried. Keep the submitted question and let re-entry query its request ID.
      setLoading(false);
      setIsStreaming(false);
      const message = chatAdmissionNotice(error, t);
      if (atCapacity) {
        setMessages(previous => previous.filter(item => item.submissionId !== submission.id));
      } else if (message) {
        setMessages(previous => [...previous, { role: "assistant", content: "", error: message }]);
      } else {
        toast.error(t("runStartFailed"));
      }
    }
    if (!voice) focusInput();
  }

  const handleStop = async () => {
    if (stopPending || !runRef.current || terminalRun(runRef.current.status)) return;
    const version = conversationVersion.current;
    setStopPending(true);
    setStopFailed(false);
    try {
      await stop();
      // The returned snapshot or the subscribed status is authoritative; never fake cancellation.
    } catch {
      if (version === conversationVersion.current) {
        setStopFailed(true);
        toast.error(t("runStopFailed"));
      }
    } finally {
      if (version === conversationVersion.current) setStopPending(false);
    }
  };

  // Open references dialog
  const openReferencesDialog = async (messageIndex: number, segmentIds: number[]) => {
    setCurrentMessageIndex(messageIndex);
    setReferencesDialogOpen(true);

    if (!segments[messageIndex]) {
      await fetchSegments(segmentIds, messageIndex);
    }
  };

  // Load history session
  const loadHistorySession = async (sessionId: number | string, restoredRun?: ChatRunSnapshot) => {
    resetConversationView();
    selectView(String(sessionId));
    const version = conversationVersion.current;
    const isCurrent = () => version === conversationVersion.current;
    setLoadingHistorySession(true);
    try {
      // Look up the live turn first. If it just completed, the following details
      // request will include its final answer; otherwise subscription replays it.
      const running = restoredRun ?? (await active(String(sessionId)).catch(() => {
        if (isCurrent()) toast.error(t("runRestoreFailed"));
        return [];
      }))[0];
      if (!isCurrent()) return;
      const response = await axios.get(`/api/chat/sessions/${encodeURIComponent(sessionId)}/details`);
      if (!isCurrent()) return;
      const sessionData = response.data;

      const historyMessages: Message[] = [];

      if (sessionData.details && sessionData.details.length > 0) {
        for (const detail of sessionData.details) {
          historyMessages.push({
            role: "user",
            detail_id: detail.id,
            content: detail.question || "",
            attachments: toHistoryAttachments(detail.attachments),
          });

          let formattedReference: any;
          if (detail.references && detail.references.length > 0) {
            const refObjects = detail.references.map((ref: any) => ({
              id: ref.id,
              originalname: ref.originalname || ref.filename || "",
              path: ref.path || "",
              mimetype: ref.mimetype,
            }));
            formattedReference = refObjects.length === 1 ? refObjects[0] : refObjects;
          }

          if (running?.detail_id === detail.id) continue;
          historyMessages.push({
            role: "assistant",
            appId: detail.appId === undefined ? sessionData.appId : detail.appId,
            content: detail.answer || "",
            toolSteps: projectToolSteps(detail.tool_steps ?? [], detail.updated_at ?? ""),
            skillArtifacts: turnArtifacts(sessionId, detail.skill_artifacts),
            voice: detail.interaction_mode === "voice",
            heardChars: detail.voice_heard_chars ?? undefined,
            error: detail.error ? chatRunFailureNotice(detail.error, t) : undefined,
            reference: formattedReference,
            segment_ids: detail.segmentsIds || [],
            detail_id: detail.id,
            usage: detail.usage,
          });
        }
      }

      // 把数字员工切回这条会话原本用的那个。
      //
      // 不做这件事的后果不是"显示不对"——会话视图里根本不渲染员工选择器，
      // 用户看不见当前是谁、也没法改。继续提问就带着上次选的员工跑，
      // 于是找不到原来那条会话依赖的 skill，而界面上毫无提示。
      //
      // 老会话可能没记 app_id（线上 44%），那时保持当前选择不动 ——
      // 强行清空会让它们连默认员工都没有，比不改更糟。
      if (sessionData.appId != null) {
        handleAppSelect(String(sessionData.appId));
        pendingRestoredApp.current = apps.some((app) => app.id === Number(sessionData.appId))
          ? null
          : String(sessionData.appId);
      }

      setMessages(historyMessages);
      setChatId(String(sessionId));
      window.history.replaceState({ ragentChatScope: scope }, "", currentViewUrl(String(sessionId)));
      if (running) attachRun(running, version);
    } catch (error: any) {
      if (!isCurrent()) return;
      selectView(null);
      window.history.replaceState({ ragentChatScope: scope }, "", currentViewUrl(null));
      console.error("Load history session failed:", error);
      alert(`${t("loadHistoryFailed")}: ${error.response?.data?.error || error.message}`);
    } finally {
      if (isCurrent()) setLoadingHistorySession(false);
    }
  };

  useEffect(() => {
    const wanted = pendingRestoredApp.current;
    if (!appsLoading && wanted && apps.some((app) => String(app.id) === wanted)) {
      handleAppSelect(wanted);
      pendingRestoredApp.current = null;
    }
  }, [apps, appsLoading, handleAppSelect]);

  const loadHistoryRef = useRef(loadHistorySession);
  loadHistoryRef.current = loadHistorySession;
  const newViewRef = useRef(startNewConversation);
  newViewRef.current = startNewConversation;
  const canNavigate = useRef<() => boolean>(() => true);
  canNavigate.current = () => !(call.active || call.preparing || voiceStatus === "recording" ||
    sttStatus === "processing" || sttStatus === "uploading") || window.confirm(t("confirmLeaveVoice"));

  useEffect(() => {
    const navigate = (event: Event) => {
      if (window.location.pathname !== "/chat") return;
      const id = new URLSearchParams(window.location.search).get("session_id");
      if (id === selectedSession.current && !admissionPending.current && !loadingHistorySession) return;
      if (event.type === "popstate" && !canNavigate.current()) {
        window.history.pushState(null, "", currentViewUrl(selectedSession.current));
        return;
      }
      if (id && /^\d+$/.test(id)) void loadHistoryRef.current(id);
      else newViewRef.current(false);
    };
    const before = (event: Event) => { if (!canNavigate.current()) event.preventDefault(); };
    const create = () => newViewRef.current();
    window.addEventListener("popstate", navigate);
    window.addEventListener("ragent:chat-navigate", navigate);
    window.addEventListener("ragent:new-conversation", create);
    window.addEventListener("ragent:before-chat-navigation", before);
    return () => {
      window.removeEventListener("popstate", navigate);
      window.removeEventListener("ragent:chat-navigate", navigate);
      window.removeEventListener("ragent:new-conversation", create);
      window.removeEventListener("ragent:before-chat-navigation", before);
    };
  }, [loadingHistorySession]);

  const restoreErrorRef = useRef("");
  restoreErrorRef.current = t("runRestoreFailed");
  useEffect(() => {
    if (!workspace.ready || !user?.id || !operationTenantId) return;
    const entry = `${user.id}:${operationTenantId}`;
    if (restoreEntry.current === entry) return;
    restoreEntry.current = entry;
    const version = conversationVersion.current;
    let cancelled = false;
    const valid = () => !cancelled && version === conversationVersion.current;
    void (async () => {
      try {
        const search = new URLSearchParams(window.location.search);
        if (window.history.state?.ragentChatScope && window.history.state.ragentChatScope !== scope) {
          window.history.replaceState(null, "", "/chat");
          search.delete("session_id");
          search.delete("new");
        }
        const explicit = search.get("session_id");
        const lastView = getTabValue(scope);
        const pendingNew = window.history.state?.ragentChatScope === scope
          ? window.history.state.pendingNewRequest : undefined;
        if (!explicit && typeof pendingNew === "string" && search.get("new") === "1") {
          selectView(null);
          const [admitted] = await active(undefined, pendingNew);
          if (!valid() || !admitted) return;
          moveNewDraft(admitted.session_id);
          await loadHistoryRef.current(admitted.session_id, admitted);
          return;
        }
        if (!explicit && (search.get("new") === "1" ||
            (lastView === "new" && !getTabValue(`${chatRunStorageKey()}:pending`)))) {
          selectView(null);
          return;
        }
        let remembered: { run_id?: string; session_id?: string } = {};
        let pending: string | null = null;
        try {
          remembered = JSON.parse(
            sessionStorage.getItem(chatRunStorageKey()) ||
              localStorage.getItem(chatRunStorageKey()) ||
              "{}"
          );
          pending = sessionStorage.getItem(`${chatRunStorageKey()}:pending`);
        } catch {}
        const wanted = explicit ?? (search.get("new") !== "1" ? lastView : null);
        if (wanted && /^\d+$/.test(wanted)) {
          if (valid()) await loadHistoryRef.current(wanted);
          return;
        }
        displayDraft(getTabValue(draftKey(null)) ?? "");
        const runs = await active(undefined, pending ?? undefined);
        if (!valid()) return;
        if (runs[0]) {
          if (!terminalRun(runs[0].status))
            await loadHistoryRef.current(runs[0].session_id, runs[0]);
          return;
        }
        if (remembered.run_id) {
          const last = await snapshot(remembered.run_id);
          if (!valid()) return;
          if (!terminalRun(last.status)) {
            await loadHistoryRef.current(last.session_id, last);
          } else {
            // Finished conversations stay in history, not in automatic entry recovery.
            try {
              sessionStorage.removeItem(chatRunStorageKey());
              localStorage.removeItem(chatRunStorageKey());
            } catch {}
          }
        }
      } catch {
        if (valid()) toast.error(restoreErrorRef.current);
      }
    })();
    return () => {
      cancelled = true;
      if (restoreEntry.current === entry) restoreEntry.current = "";
    };
    // Intentionally run once per ready actor/workspace, not whenever history or selection changes.
  }, [workspace.ready, user?.id, operationTenantId, active, snapshot]);

  // Shared input props for WelcomeView and ChatInputComposite
  const inputProps = {
    input,
    onInputChange: setInput,
    onSend: handleSend,
    onStop: handleStop,
    loading,
    isStreaming,
    attachments,
    pendingAttachments,
    uploading,
    onFileSelect: handleFileSelect,
    onFileDrop: handleFileDrop,
    onRemoveAttachment: removeAttachment,
    fileInputRef,
    apps,
    appsLoading,
    selectedAppId,
    appDatasets,
    optionalDatasetSelections,
    selectedDatasetIds,
    onAppSelect: handleAppSelect,
    onDatasetToggle: handleDatasetToggle,
    onClearDatasets: handleClearDatasets,
    currentTenantId: operationTenantId,
    organizedDatasets,
    orgLoading,
    voiceStatus,
    voiceLevel,
    voiceSecondsElapsed,
    voiceMaxSeconds,
    sttStatus,
    onVoiceEnter: () => { cancelRecording(); void call.enter(); },
    onMicClick: startRecording,
    onVoiceStop: stopRecording,
    onVoiceCancel: cancelRecording,
  };

  const failuresHere = capacityFailures.filter(item => item.scope === scope && item.session === selectedSession.current);
  const visibleMessages = failuresHere.length ? [
    ...messages,
    ...failuresHere.map(item => ({
      role: "user" as const, content: item.question, attachments: item.attachments, retryId: item.id,
    })),
  ] : messages;
  const showWelcomeView = visibleMessages.length === 0;

  return (
    <>
      <div ref={chatContainerRef} className="w-full h-full min-h-0 relative">
        {loading &&
          (connection === "reconnecting" ||
            runStatus === "stopping" ||
            stopPending ||
            stopFailed) && (
            <div
              role="status"
              className="absolute top-2 inset-x-4 z-10 rounded-md border bg-background px-3 py-2 text-sm text-muted-foreground"
            >
              {runStatus === "stopping" || stopPending
                ? t("runStopping")
                : connection === "reconnecting"
                  ? t("runReconnecting")
                  : t("runStopFailed")}
              {stopFailed && (
                <button type="button" className="ml-2 underline" onClick={handleStop}>
                  {t("runStopRetry")}
                </button>
              )}
            </div>
          )}
        {loadingHistorySession ? (
          <div role="status" className="flex h-full items-center justify-center text-muted-foreground">{t("loadingHistory")}</div>
        ) : call.active ? (
          <VoiceConversationPanel voice={{ ...call, exit: exitCall }} busy={loading || isStreaming}
            input={input} setInput={setInput} send={handleSend}
            confirmations={knowledgeWrites.map(selection => <KnowledgeWriteCard key={selection.request_id} selection={selection} />)} />
        ) : showWelcomeView ? (
          <WelcomeView {...inputProps} />
        ) : (
          <div className="relative flex h-full min-h-0 w-full">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col mx-auto px-1 sm:px-4 max-w-4xl">
              <MessageList
                apps={apps}
                streamingAppId={streamingAppId}
                messages={visibleMessages}
                onRetryAdmission={id => {
                  const retry = failuresHere.find(item => item.id === id);
                  if (retry) return sendQuestion(retry.question, false, retry);
                }}
                retryDisabled={loading || uploading}
                streamingVoice={streamingVoice}
                streamingMessage={visibleStreamingMessage}
                isStreaming={isStreaming}
                knowledgeWriteCards={knowledgeWrites.map((selection) => (
                  <KnowledgeWriteCard key={selection.request_id} selection={selection} />
                ))}
                toolSteps={toolSteps}
                toolsRunning={isStreaming}
                segments={segments}
                segmentsLoading={segmentsLoading}
                onOpenReferences={openReferencesDialog}
                onPreviewFile={(file) => {
                  const filename = file.originalname || file.filename || "";
                  const url = file.id
                    ? getFileDownloadUrl(file.id, file.filename || filename)
                    : file.sourceUrl || file.path;
                  if (!url) return;
                  const absoluteUrl = new URL(url, window.location.origin).href;
                  const resource = attachmentPreviewResource({ filename, url: url.startsWith("/api/oss/") ? url : absoluteUrl });
                  if (resource) setPreviewResource(resource);
                  else downloadChatLink(workspaceUrl(absoluteUrl), filename);
                }}
                onPreviewAttachment={(attachment) => {
                  const resource = attachmentPreviewResource(attachment);
                  if (resource) setPreviewResource(resource);
                  else handlePreviewAttachment(attachment);
                }}
                onPreviewResource={setPreviewResource}
                sendFeedback={sendFeedback}
                messagesContainerRef={messagesContainerRef}
                messagesEndRef={messagesEndRef}
              />

              {showJumpToLatest && (
                <button type="button" className="my-1 self-center rounded-full border bg-background px-3 py-1 text-xs shadow-sm hover:bg-muted" onClick={scrollToBottom}>
                  ↓ {t("jumpToLatest")}
                </button>
              )}
              <div
                className="flex-shrink-0"
                style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
              >
                <ChatInputComposite {...inputProps} placeholder={t("placeholderReply")} />
              </div>
            </div>
            {previewResource && (
              <ResourcePreviewPanel
                resource={previewResource}
                onClose={() => setPreviewResource(null)}
              />
            )}
          </div>
        )}
      </div>

      <FilePreviewDialog
        file={previewFile}
        open={!!previewFile}
        onOpenChange={(v) => !v && setPreviewFile(null)}
      />

      <ReferencesDialog
        open={referencesDialogOpen}
        onOpenChange={setReferencesDialogOpen}
        segments={segments}
        segmentsLoading={segmentsLoading}
        currentMessageIndex={currentMessageIndex}
      />
    </>
  );
}
