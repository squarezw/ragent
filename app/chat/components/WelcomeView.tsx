"use client";

import styles from "./ChatComposer.module.css";

import React from "react";
import { Bot } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTimeGreeting } from "@/hooks/useTimeGreeting";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import ChatInputComposite from "./ChatInputComposite";
import AppShortcuts from "./AppShortcuts";
import type { Attachment, PendingAttachment } from "../hooks/useFileAttachments";

interface App {
  id: number;
  name: string;
  description: string;
  dataset_ids: string[];
  is_default?: boolean;
}

interface Dataset {
  id: string;
  name: string;
}

interface WelcomeViewProps {
  // Input state
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  loading: boolean;
  isStreaming: boolean;

  // File handling
  attachments: Attachment[];
  pendingAttachments: PendingAttachment[];
  uploading: boolean;
  onFileSelect: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFileDrop: (files: File[]) => void;
  onRemoveAttachment: (index: number) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;


  // Dataset selection
  apps: App[];
  appsLoading: boolean;
  selectedAppId: string;
  selectedDatasets: Dataset[];
  defaultDatasetIds: Set<string>;
  availableDatasets: Map<string, Dataset>;
  hasOverride: boolean;
  onRestoreDatasets: () => void;
  onAppSelect: (appId: string) => void;
  onDatasetToggle: (datasetId: string) => void;
  onClearDatasets?: () => void;
  currentTenantId?: number | string | null;
  organizedDatasets: any;
  orgLoading: boolean;
  // Voice input
  voiceStatus?: "idle" | "recording" | "stopping";
  voiceLevel?: number;
  voiceSecondsElapsed?: number;
  voiceMaxSeconds?: number;
  sttStatus?: "idle" | "uploading" | "processing" | "completed" | "failed";
  onVoiceEnter?: () => void;
  onMicClick?: () => void;
  onVoiceStop?: () => void;
  onVoiceCancel?: () => void;
}

export default function WelcomeView({
  input,
  onInputChange,
  onSend,
  onStop,
  loading,
  isStreaming,
  attachments,
  pendingAttachments,
  uploading,
  onFileSelect,
  onFileDrop,
  onRemoveAttachment,
  fileInputRef,
  apps,
  appsLoading,
  selectedAppId,
  selectedDatasets,
  defaultDatasetIds,
  availableDatasets,
  hasOverride,
  onRestoreDatasets,
  onAppSelect,
  onDatasetToggle,
  onClearDatasets,
  currentTenantId,
  organizedDatasets,
  orgLoading,
  voiceStatus,
  voiceLevel,
  voiceSecondsElapsed,
  voiceMaxSeconds,
  sttStatus,
  onVoiceEnter,
  onMicClick,
  onVoiceStop,
  onVoiceCancel,
}: WelcomeViewProps) {
  const t = useTranslations("chat");
  const greeting = useTimeGreeting();
  const { user } = useCurrentUser();

  const displayName = user?.nickname?.trim() || user?.username?.trim() || "";

  return (
    <div className={`flex flex-col items-center h-full min-h-0 w-full ${styles.welcome}`}>
      <div className="flex flex-col items-center max-w-3xl w-full">
        {/* AI Icon */}
        <div className={`${styles.welcomeIntro} mb-6`}>
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center">
            <Bot className="w-8 h-8 text-primary" />
          </div>
        </div>

        {/* Greeting */}
        <h1 className={`${styles.welcomeIntro} text-2xl font-semibold text-foreground mb-8`}>
          {greeting}
          {displayName && <span className="text-primary">, {displayName}</span>}
        </h1>

        {/* Input Composite */}
        <div className={`${styles.welcomeInput} w-full`}>
          <ChatInputComposite
            input={input}
            onInputChange={onInputChange}
            onSend={onSend}
            onStop={onStop}
            loading={loading}
            isStreaming={isStreaming}
            attachments={attachments}
            pendingAttachments={pendingAttachments}
            uploading={uploading}
            onFileSelect={onFileSelect}
            onFileDrop={onFileDrop}
            onRemoveAttachment={onRemoveAttachment}
            fileInputRef={fileInputRef}
            placeholder={t("placeholderInitial")}
            apps={apps}
            appsLoading={appsLoading}
            selectedAppId={selectedAppId}
            selectedDatasets={selectedDatasets}
            defaultDatasetIds={defaultDatasetIds}
            availableDatasets={availableDatasets}
            hasOverride={hasOverride}
            onRestoreDatasets={onRestoreDatasets}
            onAppSelect={onAppSelect}
            onDatasetToggle={onDatasetToggle}
            onClearDatasets={onClearDatasets}
            currentTenantId={currentTenantId}
            organizedDatasets={organizedDatasets}
            orgLoading={orgLoading}
            voiceStatus={voiceStatus}
            voiceLevel={voiceLevel}
            voiceSecondsElapsed={voiceSecondsElapsed}
            voiceMaxSeconds={voiceMaxSeconds}
            sttStatus={sttStatus}
            onVoiceEnter={onVoiceEnter}
            onMicClick={onMicClick}
            onVoiceStop={onVoiceStop}
            onVoiceCancel={onVoiceCancel}
          />
        </div>

        {/* App Shortcuts */}
        <div className={`${styles.welcomeShortcuts} w-full`}>
          <AppShortcuts
            apps={apps}
            appsLoading={appsLoading}
            selectedAppId={selectedAppId}
            onAppSelect={onAppSelect}
          />
        </div>
      </div>
    </div>
  );
}
