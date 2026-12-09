import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AlertCircle, FileText, Hash, Paperclip, RefreshCw, SendHorizontal, X } from "lucide-react";

import { cn } from "../../lib/cn";
import { type AttachmentDto, attachmentUpload } from "../../lib/ipc";
import { playMessageSendSound } from "../../lib/sounds";
import { useAuthStore } from "../../stores/authStore";
import { useMessageStore } from "../../stores/messageStore";
import { useThemeStore } from "../../stores/themeStore";
import { useUiStore } from "../../stores/uiStore";
import { Button, EmptyState, ErrorState, LoadingState, MessageCard } from "../ui";

export interface MessageViewProps {
  channelId: string;
  channelLabel: string;
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function MessageView({ channelId, channelLabel }: MessageViewProps) {
  const { user } = useAuthStore();
  const isLive = user != null;

  const {
    messagesByChannel: previewMessagesByChannel,
    sendPreviewMessage,
    toggleReaction: togglePreviewReaction,
    viewMode,
    setViewMode,
  } = useUiStore();
  const compactMode = useThemeStore((s) => s.density === "compact");

  const {
    messagesByChannel: liveMessagesByChannel,
    hasMoreByChannel,
    outboxByChannel,
    typingByChannel,
    gatewayStatus,
    loadingChannelId,
    loadMessages,
    loadOlderMessages,
    sendMessage,
    retryOutbox,
    discardOutbox,
    editMessage,
    deleteMessage,
    toggleReaction: toggleLiveReaction,
    sendTyping,
    pruneExpiredTyping,
  } = useMessageStore();

  const [draft, setDraft] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentDto[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const lastTypingSentRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);

  useEffect(() => {
    if (!isLive || !channelId) return;
    void loadMessages(channelId);
  }, [isLive, channelId, loadMessages]);

  useEffect(() => {
    if (!isLive) return;
    const timer = window.setInterval(() => pruneExpiredTyping(), 1500);
    return () => window.clearInterval(timer);
  }, [isLive, pruneExpiredTyping]);

  const previewMessages = previewMessagesByChannel[channelId] ?? [];
  const liveMessages = liveMessagesByChannel[channelId] ?? [];
  const outboxItems = outboxByChannel[channelId] ?? [];
  const typingUsers = typingByChannel[channelId] ?? [];
  const hasMore = Boolean(hasMoreByChannel[channelId]);
  const isLoading = isLive && loadingChannelId === channelId;
  const useVirtualizedList = isLive && liveMessages.length > 40;

  const virtualizer = useVirtualizer({
    count: useVirtualizedList ? liveMessages.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => (compactMode ? 52 : 76),
    overscan: 8,
  });

  useEffect(() => {
    const count = isLive ? liveMessages.length : previewMessages.length;
    const prev = prevMsgCountRef.current;
    prevMsgCountRef.current = count;
    const el = scrollContainerRef.current;
    if (!el || count <= prev) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140 || prev === 0) {
      el.scrollTop = el.scrollHeight;
    }
  }, [isLive, liveMessages.length, previewMessages.length, channelId]);

  const replyPreview = isLive
    ? liveMessages.find((m) => m.id === replyToId)
    : previewMessages.find((m) => m.id === replyToId);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (isLive && value.trim()) {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 2500) {
        lastTypingSentRef.current = now;
        void sendTyping(channelId);
      }
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || !isLive) return;
    setActionError(null);
    setUploadingAttachment(true);
    try {
      for (const file of Array.from(files)) {
        const buf = await file.arrayBuffer();
        const uploaded = await attachmentUpload(
          channelId,
          file.name,
          new Uint8Array(buf),
          file.type || undefined,
        );
        setPendingAttachments((prev) => [...prev, uploaded]);
      }
    } catch (err) {
      setActionError(String(err));
    } finally {
      setUploadingAttachment(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed && pendingAttachments.length === 0) return;
    setActionError(null);
    if (isLive) {
      setDraft("");
      const targetReply = replyToId;
      const attIds = pendingAttachments.map((a) => a.id);
      setReplyToId(null);
      setPendingAttachments([]);
      void sendMessage(channelId, trimmed, targetReply, attIds);
      playMessageSendSound();
    } else {
      sendPreviewMessage(channelId, trimmed);
      playMessageSendSound();
      setDraft("");
      setReplyToId(null);
    }
  };

  const handleCopy = (content: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(content);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1800);
    }
  };

  if (!isLive && viewMode === "loading") {
    return <LoadingState label={`Loading ${channelLabel} history...`} />;
  }

  if (!isLive && viewMode === "error") {
    return (
      <ErrorState
        title="Connection Interrupted"
        message="Unable to reach the Vox server for this channel."
        onRetry={() => setViewMode("normal")}
      />
    );
  }

  return (
    <div key={channelId} className="vox-animate-view flex flex-1 flex-col min-w-0">
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mb-4 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3.5 py-2.5 text-xs text-[var(--vox-text-secondary)] flex items-center justify-between gap-2">
          <div>
            {isLive ? (
              <>
                <span className="font-semibold text-[var(--vox-text-primary)]">
                  Live Channel Sync
                </span>{" "}
                — Messages are persisted on your Vox server and cached locally in SQLite.
              </>
            ) : (
              <>
                <span className="font-semibold text-[var(--vox-text-primary)]">
                  UI Preview Mode
                </span>{" "}
                — Sign in to a Vox server to send and receive real-time messages.
              </>
            )}
          </div>
          {isLive && (
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                gatewayStatus === "connected"
                  ? "bg-emerald-500/15 text-emerald-400"
                  : gatewayStatus === "reconnecting" || gatewayStatus === "connecting"
                    ? "bg-amber-500/15 text-amber-400"
                    : "bg-rose-500/15 text-rose-400",
              )}
            >
              {gatewayStatus}
            </span>
          )}
        </div>

        {isLive && hasMore && (
          <div className="mb-3 flex justify-center">
            <Button size="sm" variant="secondary" onClick={() => void loadOlderMessages(channelId)}>
              Load older messages
            </Button>
          </div>
        )}

        {isLoading && liveMessages.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--vox-text-muted)]">
            Loading messages...
          </div>
        ) : isLive ? (
          liveMessages.length === 0 && outboxItems.length === 0 ? (
            <EmptyState
              icon={<Hash className="h-6 w-6" />}
              title={`Welcome to ${channelLabel}`}
              description="This is the start of the channel. Send the first message below."
            />
          ) : (
            <div className="space-y-0.5">
              {useVirtualizedList ? (
                <div
                  style={{
                    height: `${virtualizer.getTotalSize()}px`,
                    width: "100%",
                    position: "relative",
                  }}
                >
                  {virtualizer.getVirtualItems().map((virtualItem) => {
                    const msg = liveMessages[virtualItem.index];
                    return (
                      <div
                        key={msg.id}
                        data-index={virtualItem.index}
                        ref={virtualizer.measureElement}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          transform: `translateY(${virtualItem.start}px)`,
                        }}
                      >
                        <MessageCard
                          id={msg.id}
                          authorId={msg.author_id}
                          authorAvatarKey={msg.author_avatar_key}
                          authorName={msg.author_display_name}
                          timestamp={formatMessageTime(msg.created_at)}
                          content={msg.content}
                          edited={msg.edited_at != null}
                          compact={compactMode}
                          canEdit={msg.author_id === user.id}
                          canDelete={msg.author_id === user.id}
                          replyTo={
                            msg.reply_preview
                              ? {
                                  authorName: msg.reply_preview.author_display_name,
                                  snippet: msg.reply_preview.content_preview,
                                }
                              : undefined
                          }
                          reactions={msg.reactions.map((r) => ({
                            emoji: r.emoji,
                            count: r.count,
                            reactedByMe: r.reacted_by_me,
                          }))}
                          attachments={msg.attachments ?? []}
                          onToggleReaction={(id, emoji) => {
                            const existing = msg.reactions.find((r) => r.emoji === emoji);
                            void toggleLiveReaction(
                              channelId,
                              id,
                              emoji,
                              Boolean(existing?.reacted_by_me),
                            ).catch((err) => setActionError(String(err)));
                          }}
                          onReply={(id) => setReplyToId(id)}
                          onEdit={(id, newContent) => {
                            void editMessage(channelId, id, newContent).catch((err) =>
                              setActionError(String(err)),
                            );
                          }}
                          onDelete={(id) => {
                            void deleteMessage(channelId, id).catch((err) =>
                              setActionError(String(err)),
                            );
                          }}
                          onCopy={handleCopy}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : (
                liveMessages.map((msg) => (
                  <div key={msg.id} className="vox-animate-msg">
                    <MessageCard
                      id={msg.id}
                      authorId={msg.author_id}
                      authorAvatarKey={msg.author_avatar_key}
                      authorName={msg.author_display_name}
                      timestamp={formatMessageTime(msg.created_at)}
                      content={msg.content}
                      edited={msg.edited_at != null}
                      compact={compactMode}
                      canEdit={msg.author_id === user.id}
                      canDelete={msg.author_id === user.id}
                      replyTo={
                        msg.reply_preview
                          ? {
                              authorName: msg.reply_preview.author_display_name,
                              snippet: msg.reply_preview.content_preview,
                            }
                          : undefined
                      }
                      reactions={msg.reactions.map((r) => ({
                        emoji: r.emoji,
                        count: r.count,
                        reactedByMe: r.reacted_by_me,
                      }))}
                      attachments={msg.attachments ?? []}
                      onToggleReaction={(id, emoji) => {
                        const existing = msg.reactions.find((r) => r.emoji === emoji);
                        void toggleLiveReaction(
                          channelId,
                          id,
                          emoji,
                          Boolean(existing?.reacted_by_me),
                        ).catch((err) => setActionError(String(err)));
                      }}
                      onReply={(id) => setReplyToId(id)}
                      onEdit={(id, newContent) => {
                        void editMessage(channelId, id, newContent).catch((err) =>
                          setActionError(String(err)),
                        );
                      }}
                      onDelete={(id) => {
                        void deleteMessage(channelId, id).catch((err) =>
                          setActionError(String(err)),
                        );
                      }}
                      onCopy={handleCopy}
                    />
                  </div>
                ))
              )}

              {outboxItems.map((item) => (
                <div
                  key={item.client_nonce}
                  className="flex items-center justify-between gap-2 rounded-[var(--vox-radius-sm)] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium text-amber-300">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {item.status === "failed" ? "Failed to send" : "Pending delivery"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[var(--vox-text-primary)]">{item.content}</p>
                    {item.last_error && (
                      <p className="text-[11px] text-rose-300">{item.last_error}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="sm" variant="secondary" onClick={() => void retryOutbox(item)}>
                      <RefreshCw className="h-3 w-3 mr-1" />
                      Retry
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void discardOutbox(channelId, item.client_nonce)}
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : !isLive && (viewMode === "empty" || previewMessages.length === 0) ? (
          <EmptyState
            icon={<Hash className="h-6 w-6" />}
            title={`Welcome to ${channelLabel}`}
            description="This is the start of the channel preview. Send a message below to test the composer."
          />
        ) : (
          <div className="space-y-0.5">
            {previewMessages.map((msg) => (
              <MessageCard
                key={msg.id}
                id={msg.id}
                authorName={msg.authorName}
                authorRole={msg.authorRole}
                authorColor={msg.authorColor}
                timestamp={msg.timestamp}
                content={msg.content}
                edited={msg.edited}
                replyTo={msg.replyTo}
                reactions={msg.reactions}
                compact={compactMode}
                onToggleReaction={(id, emoji) => togglePreviewReaction(channelId, id, emoji)}
                onReply={(id) => setReplyToId(id)}
                onCopy={handleCopy}
              />
            ))}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-4 py-3">
        {actionError && (
          <div className="mb-1.5 flex items-center justify-between text-xs text-rose-400">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="ml-2 text-[var(--vox-text-muted)] hover:text-[var(--vox-text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {copiedNotice && (
          <div className="mb-1.5 text-[11px] text-emerald-400">Copied message text</div>
        )}
        {isLive && typingUsers.length > 0 && (
          <div className="mb-1.5 flex items-center gap-2 text-[11px] text-[var(--vox-text-muted)]">
            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
              <span className="vox-typing-dot" />
              <span className="vox-typing-dot" />
              <span className="vox-typing-dot" />
            </span>
            <span>
              <strong className="font-medium text-[var(--vox-text-secondary)]">
                {typingUsers.map((t) => t.display_name).join(", ")}
              </strong>{" "}
              {typingUsers.length === 1 ? "is" : "are"} typing...
            </span>
          </div>
        )}

        {replyPreview && (
          <div className="mb-2 flex items-center justify-between rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-1.5 text-xs">
            <span className="truncate text-[var(--vox-text-secondary)]">
              Replying to{" "}
              <strong className="text-[var(--vox-text-primary)]">
                {"author_display_name" in replyPreview
                  ? replyPreview.author_display_name
                  : replyPreview.authorName}
              </strong>
              : {replyPreview.content}
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyToId(null)}
              className="ml-2 text-[var(--vox-text-muted)] hover:text-[var(--vox-text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {pendingAttachments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2">
            {pendingAttachments.map((att) => (
              <div
                key={att.id}
                className="inline-flex items-center gap-1.5 rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-2.5 py-1 text-xs"
              >
                <FileText className="h-3.5 w-3.5 text-[var(--vox-accent)]" />
                <span className="max-w-[160px] truncate">{att.original_name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${att.original_name}`}
                  onClick={() =>
                    setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                  }
                  className="text-[var(--vox-text-muted)] hover:text-[var(--vox-text-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <form
          onDragOver={(e) => {
            if (isLive) e.preventDefault();
          }}
          onDrop={(e) => {
            if (!isLive) return;
            e.preventDefault();
            void handleFilesSelected(e.dataTransfer.files);
          }}
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-2 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] px-3 py-2 focus-within:border-[var(--vox-accent)] transition-colors"
        >
          {isLive && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesSelected(e.target.files)}
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={uploadingAttachment}
                aria-label="Attach file"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
            </>
          )}
          <input
            type="text"
            value={draft}
            onChange={(e) => handleDraftChange(e.target.value)}
            placeholder={
              uploadingAttachment ? "Uploading attachment..." : `Message ${channelLabel}`
            }
            aria-label={`Message ${channelLabel}`}
            className="flex-1 bg-transparent text-sm text-[var(--vox-text-primary)] placeholder:text-[var(--vox-text-muted)] outline-none"
          />
          <Button
            type="submit"
            size="sm"
            variant={draft.trim() || pendingAttachments.length > 0 ? "primary" : "ghost"}
            disabled={!draft.trim() && pendingAttachments.length === 0}
            aria-label="Send message"
          >
            <SendHorizontal className="h-4 w-4" />
          </Button>
        </form>
      </div>
    </div>
  );
}
