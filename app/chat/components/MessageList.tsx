import React from "react";
import { spokenText } from "@/lib/voiceDialogue";
import ToolActivity, { type ToolStep } from "./ToolActivity";
import { useTranslations } from "next-intl";
import { copyText } from "@/lib/clipboard";
import { toast } from "sonner";
import styles from "./MessageList.module.css";
import { Bot, Copy, FileSpreadsheet, FileText, FileType } from "lucide-react";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import ChatArtifactCards from "./ChatArtifactCards";
import type { ChatTurnArtifact } from "@/lib/chatTurnArtifacts";
import FeedbackUI from "@/app/chat/components/FeedbackUI";
import ReferencesDisplay from "@/app/chat/components/ReferencesDisplay";
import type { Attachment } from "@/app/chat/hooks/useFileAttachments";
import type { TurnUsage } from "@/types/token-usage";
import type { PreviewResource } from "@/lib/chatResourcePreview";

function getFileIcon(mimetype?: string) {
  if (mimetype?.includes("pdf") || mimetype?.includes("PDF")) {
    return <FileType className="w-4 h-4 text-destructive" />;
  }

  if (
    mimetype?.includes("csv") ||
    mimetype?.includes("excel") ||
    mimetype?.includes("spreadsheet") ||
    mimetype?.includes("Excel")
  ) {
    return <FileSpreadsheet className="w-4 h-4 text-success" />;
  }

  return <FileText className="w-4 h-4 text-info" />;
}

interface Message {
  retryId?: string;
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

interface MessageListProps {
  onRetryAdmission?: (id: string) => void;
  retryDisabled?: boolean;
  apps: ReadonlyArray<{ id: number; name: string }>;
  streamingAppId: number | null;
  messages: Message[];
  streamingMessage: string;
  streamingVoice?: boolean;
  isStreaming: boolean;
  segments: { [key: number]: any[] };
  segmentsLoading: { [key: number]: boolean };
  onOpenReferences: (messageIndex: number, segmentIds: number[]) => void;
  onPreviewFile: (file: any) => void;
  onPreviewAttachment: (attachment: Attachment) => void;
  sendFeedback: (detailId: number, feedbackType: string, feedbackText?: string) => Promise<any>;
  messagesContainerRef: React.Ref<HTMLDivElement>;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  /** This turn's tool calls, accumulated from `event: tool_status` frames.
   *  Rendered as a collapsible list — expanded while running, collapsed after. */
  toolSteps?: ToolStep[];
  knowledgeWriteCards?: React.ReactNode;
  /** Whether the turn is still streaming; drives the spinner and the timer. */
  toolsRunning?: boolean;
  onPreviewResource: (resource: PreviewResource) => void;
}

function AssistantHeader({ name }: { name?: string }) {
  return (
    <div className="flex min-h-8 max-w-full items-center gap-2">
      <Bot aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
      {name && <span className="min-w-0 break-words text-sm font-medium">{name}</span>}
    </div>
  );
}

export default function MessageList({
  onRetryAdmission,
  retryDisabled,
  apps,
  streamingAppId,
  messages,
  streamingMessage,
  streamingVoice,
  isStreaming,
  segments,
  segmentsLoading,
  onOpenReferences,
  onPreviewFile,
  onPreviewAttachment,
  sendFeedback,
  messagesContainerRef,
  messagesEndRef,
  toolSteps,
  knowledgeWriteCards,
  toolsRunning,
  onPreviewResource,
}: MessageListProps) {
  const t = useTranslations("chat");
  const tc = useTranslations("common");

  const toolStatusIndicator =
    toolSteps && toolSteps.length > 0 ? (
      <ToolActivity steps={toolSteps} running={Boolean(toolsRunning)} />
    ) : null;

  return (
    <div
      ref={messagesContainerRef}
      className="flex-1 min-h-0 min-w-0 overflow-y-auto pr-2"
      style={{ overflowAnchor: "none" }}
    >

      <div className="flex flex-col gap-4 pb-4">
      {messages.map((msg, i) =>
        msg.role === "user" ? (
          <div key={i} className="flex justify-end">
            <div className="min-w-0 max-w-[95%] sm:max-w-[85%]">
              <div className={styles.question}>
                {msg.content.trim() && (
                  <button
                    type="button"
                    className={`${styles.copy} rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-primary`}
                    aria-label={t("copyQuestion")}
                    title={t("copyQuestion")}
                    onClick={async () => {
                      if (await copyText(msg.content)) toast.success(tc("copied"));
                      else toast.error(tc("copyFailed"));
                    }}
                  >
                    <Copy size={14} aria-hidden="true" />
                  </button>
                )}
                <div className="min-w-0 bg-primary text-primary-foreground rounded-2xl rounded-tr-sm px-4 py-3">
                  <div className="whitespace-pre-line break-words">
                    <MarkdownRenderer content={msg.content} onPreviewResource={onPreviewResource} />
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mt-2 space-y-1">
                        {msg.attachments.map((attachment, index) => (
                          <button
                            type="button"
                            key={index}
                            onClick={() => onPreviewAttachment(attachment)}
                            className="flex items-center gap-2 text-xs bg-primary-foreground/10 px-2 py-1 rounded hover:bg-primary-foreground/20 transition-colors w-full text-left"
                          >
                            {getFileIcon(attachment.type)}
                            <span className="flex-1 truncate">{attachment.filename}</span>
                            <span className="opacity-70">({attachment.type})</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              {msg.retryId && (
                <div className="mt-2 flex flex-wrap items-center justify-end gap-2 text-sm">
                  <span role="status" className="text-muted-foreground">{t("admissionErrors.CREDIT_OWNER_CAPACITY")}</span>
                  <button type="button" disabled={retryDisabled} className="text-primary underline disabled:opacity-50"
                    onClick={() => onRetryAdmission?.(msg.retryId!)}>{t("retryAdmission")}</button>
                </div>
              )}
            </div>
          </div>
        ) : msg.voice && msg.heardChars != null && !spokenText(msg.content) && !msg.error && !msg.skillArtifacts?.length && !msg.toolSteps?.length ? (
          <p key={i} className="self-end text-xs text-muted-foreground">{t("voiceInterruptedBeforeReply")}</p>
        ) : (
          <div key={i} className="flex justify-start">
            <div className="flex flex-col items-start gap-2 min-w-0 w-full">
              <AssistantHeader name={apps.find((app) => app.id === msg.appId)?.name} />
              {Boolean(msg.toolSteps?.length) && <ToolActivity steps={msg.toolSteps!} running={false} />}
              <div className="py-3 min-w-0 w-full">
                <div className="break-words">
                  {msg.voice ? <div className="whitespace-pre-wrap">
                    {msg.heardChars == null ? spokenText(msg.content) : msg.heardChars === 0 ? <>
                      {spokenText(msg.content)}
                      <div className="mt-1 text-xs text-muted-foreground">{t("voiceUnread")}</div>
                    </> : <>
                      {spokenText(Array.from(msg.content).slice(0, msg.heardChars).join(""))}
                      <span className="text-muted-foreground">{spokenText(Array.from(msg.content).slice(msg.heardChars).join(""))}</span>
                    </>}
                  </div> : <MarkdownRenderer
                    content={msg.content}
                    artifacts={msg.skillArtifacts}
                    onPreviewResource={onPreviewResource}
                  />}
                </div>
                <ChatArtifactCards artifacts={msg.skillArtifacts} onPreviewResource={onPreviewResource} />
                {msg.error && <p role="alert" className="mt-2 whitespace-pre-wrap break-words text-sm text-destructive">{msg.error}</p>}
                <ReferencesDisplay
                  messageIndex={i}
                  reference={msg.reference}
                  segmentIds={msg.segment_ids}
                  segmentsLoading={segmentsLoading}
                  onOpenReferencesDialog={onOpenReferences}
                  onPreviewFile={onPreviewFile}
                />
                <FeedbackUI
                  detailId={msg.detail_id}
                  usage={msg.usage}
                  sendFeedback={sendFeedback}
                  content={msg.content}
                />
              </div>
            </div>
          </div>
        )
      )}

      {knowledgeWriteCards}

      {/* Thinking state - streaming started but no content yet */}
      {isStreaming && !streamingMessage && (
        <div className="flex justify-start">
          <div className="flex flex-col items-start gap-2 min-w-0 w-full">
            <AssistantHeader name={apps.find((app) => app.id === streamingAppId)?.name} />
            <div className="py-3">
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1">
                  <span className="thinking-dot" />
                  <span className="thinking-dot" />
                  <span className="thinking-dot" />
                </span>
                {toolStatusIndicator}
              </div>
              <style jsx>{`
                .thinking-dot {
                  width: 5px;
                  height: 5px;
                  background-color: #999;
                  border-radius: 50%;
                  animation: thinking 1.4s infinite ease-in-out both;
                }
                .thinking-dot:nth-child(1) {
                  animation-delay: 0s;
                }
                .thinking-dot:nth-child(2) {
                  animation-delay: 0.16s;
                }
                .thinking-dot:nth-child(3) {
                  animation-delay: 0.32s;
                }
                @keyframes thinking {
                  0%, 80%, 100% {
                    transform: scale(0.6);
                    opacity: 0.5;
                  }
                  40% {
                    transform: scale(1);
                    opacity: 1;
                  }
                }
              `}</style>
            </div>
          </div>
        </div>
      )}

      {/* Streaming message - has content */}
      {isStreaming && streamingMessage && (
        <div className="flex justify-start">
          <div className="flex flex-col items-start gap-2 min-w-0 w-full">
            <AssistantHeader name={apps.find((app) => app.id === streamingAppId)?.name} />
            <div className="py-3 min-w-0 w-full">
              <div className="break-words">
                {streamingVoice ? <span className="whitespace-pre-wrap">{spokenText(streamingMessage)}</span> : <MarkdownRenderer
                  content={streamingMessage}
                  artifacts={[]}
                  onPreviewResource={onPreviewResource}
                />}
                <span className="inline-flex items-center gap-1 ml-1 align-middle">
                  <span className="streaming-dot" />
                  <span className="streaming-dot" />
                  <span className="streaming-dot" />
                </span>
                {toolStatusIndicator && <div className="mt-1">{toolStatusIndicator}</div>}
                <style jsx>{`
                  .streaming-dot {
                    display: inline-block;
                    width: 4px;
                    height: 4px;
                    background-color: #999;
                    border-radius: 50%;
                    animation: streaming 1.4s infinite ease-in-out both;
                  }
                  .streaming-dot:nth-child(1) {
                    animation-delay: 0s;
                  }
                  .streaming-dot:nth-child(2) {
                    animation-delay: 0.16s;
                  }
                  .streaming-dot:nth-child(3) {
                    animation-delay: 0.32s;
                  }
                  @keyframes streaming {
                    0%, 80%, 100% {
                      transform: scale(0.6);
                      opacity: 0.4;
                    }
                    40% {
                      transform: scale(1);
                      opacity: 1;
                    }
                  }
                `}</style>
              </div>
            </div>
          </div>
        </div>
      )}

      <div ref={messagesEndRef} />
      </div>
    </div>
  );
}
