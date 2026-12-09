import { useEffect, useState } from "react";
import { Copy, Download, FileText, Pencil, Reply, SmilePlus, Trash2 } from "lucide-react";

import { cn } from "../../lib/cn";
import {
  attachmentDownload,
  attachmentFetchInline,
  type AttachmentDto,
  isTauriRuntime,
} from "../../lib/ipc";
import { parseSafeMessageSegments } from "../../lib/safeText";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./ContextMenu";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentItem({ att }: { att: AttachmentDto }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);

  useEffect(() => {
    if (!att.is_inline_image || !isTauriRuntime()) return;
    let cancelled = false;
    void attachmentFetchInline(att.id)
      .then((data) => {
        if (!cancelled) {
          setPreviewUrl(`data:${data.mime_type};base64,${data.base64_data}`);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [att.id, att.is_inline_image]);

  const handleDownload = () => {
    if (!isTauriRuntime() || downloading) return;
    setDownloading(true);
    setDlError(null);
    void attachmentDownload(att.id)
      .then((dest) => setSavedPath(dest))
      .catch((err) => setDlError(String(err)))
      .finally(() => setDownloading(false));
  };

  return (
    <div className="mt-2 max-w-md rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-2.5">
      {att.is_inline_image && previewUrl && (
        <img
          src={previewUrl}
          alt={att.original_name}
          className="mb-2 max-h-64 w-auto rounded-[var(--vox-radius-sm)] object-contain"
        />
      )}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-[var(--vox-accent)]" />
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[var(--vox-text-primary)]">
              {att.original_name}
            </p>
            <p className="text-[11px] text-[var(--vox-text-muted)]">
              {formatFileSize(att.size_bytes)} · {att.mime_type}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={downloading}
          onClick={handleDownload}
          aria-label={`Download ${att.original_name}`}
        >
          <Download className="h-3.5 w-3.5" />
          <span>{downloading ? "Saving..." : "Download"}</span>
        </Button>
      </div>
      {savedPath && (
        <p className="mt-1 truncate text-[11px] text-emerald-400">Saved to {savedPath}</p>
      )}
      {dlError && <p className="mt-1 text-[11px] text-rose-400">{dlError}</p>}
    </div>
  );
}

export interface MessageReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface MessageCardProps {
  id: string;
  authorId?: string;
  authorAvatarKey?: string;
  authorName: string;
  authorRole?: string;
  authorColor?: string;
  timestamp: string;
  content: string;
  edited?: boolean;
  replyTo?: { authorName: string; snippet: string };
  reactions?: MessageReaction[];
  attachments?: AttachmentDto[];
  compact?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onReply?: (messageId: string) => void;
  onEdit?: (messageId: string, content: string) => void;
  onDelete?: (messageId: string) => void;
  onCopy?: (content: string) => void;
}

export function MessageCard({
  id,
  authorId,
  authorAvatarKey,
  authorName,
  authorRole,
  authorColor,
  timestamp,
  content,
  edited = false,
  replyTo,
  reactions = [],
  attachments = [],
  compact = false,
  canEdit = false,
  canDelete = false,
  onToggleReaction,
  onReply,
  onEdit,
  onDelete,
  onCopy,
}: MessageCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);

  const commitEdit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== content) {
      onEdit?.(id, trimmed);
    }
    setEditing(false);
  };

  const card = (
    <article
      className={cn(
        "group relative flex gap-3 rounded-[var(--vox-radius-sm)] px-3 hover:bg-[var(--vox-bg-hover)] transition-colors",
        compact ? "py-1.5" : "py-2.5",
      )}
    >
      <div className="pt-0.5">
        <Avatar
          name={authorName}
          userId={authorId}
          avatarKey={authorAvatarKey}
          color={authorColor}
          size={compact ? "sm" : "md"}
        />
      </div>

      <div className="min-w-0 flex-1">
        {replyTo && (
          <div className="mb-1 flex items-center gap-1.5 text-xs text-[var(--vox-text-muted)]">
            <Reply className="h-3 w-3 shrink-0" />
            <span className="font-medium text-[var(--vox-text-secondary)]">
              {replyTo.authorName}
            </span>
            <span className="truncate">{replyTo.snippet}</span>
          </div>
        )}

        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className="text-sm font-semibold"
            style={authorColor ? { color: authorColor } : undefined}
          >
            {authorName}
          </span>
          {authorRole && (
            <span className="rounded bg-[var(--vox-accent-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--vox-accent)]">
              {authorRole}
            </span>
          )}
          <time className="text-[11px] text-[var(--vox-text-muted)]">{timestamp}</time>
        </div>

        {editing ? (
          <div className="mt-1 space-y-1">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitEdit();
                } else if (e.key === "Escape") {
                  setDraft(content);
                  setEditing(false);
                }
              }}
              autoFocus
              className="w-full rounded-[var(--vox-radius-sm)] border border-[var(--vox-accent)] bg-[var(--vox-bg-canvas)] px-2.5 py-1 text-sm text-[var(--vox-text-primary)] outline-none"
            />
            <p className="text-[11px] text-[var(--vox-text-muted)]">
              Press Enter to save, Escape to cancel
            </p>
          </div>
        ) : (
          <p className="mt-0.5 text-sm leading-relaxed text-[var(--vox-text-primary)] whitespace-pre-wrap break-words">
            {parseSafeMessageSegments(content).map((seg, idx) => {
              if (seg.type === "code") {
                return (
                  <code
                    key={idx}
                    className="rounded bg-[var(--vox-bg-canvas)] px-1 py-0.5 font-mono text-xs text-[var(--vox-accent)]"
                  >
                    {seg.text}
                  </code>
                );
              }
              if (seg.type === "link") {
                return (
                  <a
                    key={idx}
                    href={seg.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--vox-accent)] underline underline-offset-2 hover:opacity-85"
                  >
                    {seg.label}
                  </a>
                );
              }
              return <span key={idx}>{seg.text}</span>;
            })}
            {edited && (
              <span className="ml-1.5 text-[10px] text-[var(--vox-text-muted)]">(edited)</span>
            )}
          </p>
        )}

        {attachments.length > 0 && (
          <div className="space-y-1.5">
            {attachments.map((att) => (
              <AttachmentItem key={att.id} att={att} />
            ))}
          </div>
        )}

        {reactions.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                onClick={() => onToggleReaction?.(id, reaction.emoji)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors cursor-pointer",
                  reaction.reactedByMe
                    ? "border-[var(--vox-accent)] bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)] font-medium"
                    : "border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] text-[var(--vox-text-secondary)] hover:border-[var(--vox-border-strong)]",
                )}
              >
                <span>{reaction.emoji}</span>
                <span className="font-mono text-[11px]">{reaction.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 self-start rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-elevated)] p-0.5 shadow-sm">
        <Button
          variant="icon"
          aria-label="Add thumbs up reaction"
          onClick={() => onToggleReaction?.(id, "👍")}
        >
          <SmilePlus className="h-3.5 w-3.5" />
        </Button>
        <Button variant="icon" aria-label="Reply to message" onClick={() => onReply?.(id)}>
          <Reply className="h-3.5 w-3.5" />
        </Button>
        {canEdit && onEdit && (
          <Button
            variant="icon"
            aria-label="Edit message"
            onClick={() => {
              setDraft(content);
              setEditing(true);
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
        {canDelete && onDelete && (
          <Button variant="icon" aria-label="Delete message" onClick={() => onDelete(id)}>
            <Trash2 className="h-3.5 w-3.5 text-[var(--vox-status-dnd)]" />
          </Button>
        )}
        <Button variant="icon" aria-label="Copy message" onClick={() => onCopy?.(content)}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
      </div>
    </article>
  );

  return (
    <ContextMenu
      items={
        <>
          <ContextMenuItem
            icon={<SmilePlus className="h-3.5 w-3.5" />}
            onSelect={() => onToggleReaction?.(id, "👍")}
          >
            Toggle 👍 Reaction
          </ContextMenuItem>
          <ContextMenuItem icon={<Reply className="h-3.5 w-3.5" />} onSelect={() => onReply?.(id)}>
            Reply
          </ContextMenuItem>
          {canEdit && onEdit && (
            <ContextMenuItem
              icon={<Pencil className="h-3.5 w-3.5" />}
              onSelect={() => {
                setDraft(content);
                setEditing(true);
              }}
            >
              Edit Message
            </ContextMenuItem>
          )}
          {canDelete && onDelete && (
            <ContextMenuItem
              destructive
              icon={<Trash2 className="h-3.5 w-3.5" />}
              onSelect={() => onDelete(id)}
            >
              Delete Message
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Copy className="h-3.5 w-3.5" />}
            onSelect={() => onCopy?.(content)}
          >
            Copy Text
          </ContextMenuItem>
        </>
      }
    >
      {card}
    </ContextMenu>
  );
}
