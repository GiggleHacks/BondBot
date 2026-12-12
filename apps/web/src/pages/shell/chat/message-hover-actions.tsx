import { i18n } from "@lingui/core";
import { Trans, useLingui } from "@lingui/react/macro";
import type { MessageReaction, ThreadMessage } from "@rakazo/contracts";
import { canReactToThreadMessage, MESSAGE_REACTIONS } from "@rakazo/contracts";
import {
  canMarkMessageUnread,
  canPinMessage,
  copyableMessageText,
  formatTimeSeparator,
  skippableMessageImages,
} from "@rakazo/core";
import { imageSkipActionLabel, imageSkipFailedLabel } from "@rakazo/i18n/image-skip";
import {
  CopyTextFallback,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useCopyText,
} from "@rakazo/ui-web";
import {
  Check,
  Copy,
  Hash,
  ImageOff,
  MessageSquareDot,
  MoreHorizontal,
  Pin,
  PinOff,
  Reply,
  Smile,
  Square,
  Volume2,
} from "lucide-react";
import { useState } from "react";
import { MessageHoverMetadata } from "../../../components/messages/MessageHoverMetadata";
import { StampTime } from "../../../components/messages/StampTime";
import { isPendingSendMessage } from "../../../lib/composer/pending-send";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { useSave } from "../../../lib/query/query";

import { useMessagePins } from "./message-pins";

// Local change (BondBot, 2026-11-21): no emoji reaction button in the action row.
const SHOW_REACTION_BUTTON = false;

// Below `md` the transcript pads 1rem, so a card frame capped at `100% - 8rem` leaves 9rem (144px)
// for its rail. Measured in Chromium at 720px: the clock with two 28px actions needs 115px, with
// three 146px. Past two actions a card's rail drops the clock there; the exact time stays in More.
const CARD_RAIL_ACTIONS_WITH_CLOCK_BELOW_MD = 2;

type MessageHoverActionsProps = {
  message: ThreadMessage;
  /** Which side of the chat the message sits on; menus open toward the middle. */
  side?: "start" | "end";
  /** Names whose message this is, when the chat names speakers. */
  speakerName?: string;
  onReply: (message: ThreadMessage) => void;
  onMarkUnread: (message: ThreadMessage) => void;
  markedUnread?: boolean;
  skipImageTarget?: ArtifactTarget;
  onReact: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
  speech?: { speaking: boolean; disabled: boolean; onSpeak: () => void };
};

export function MessageHoverActions(props: MessageHoverActionsProps) {
  const { message, skipImageTarget } = props;
  const images = skippableMessageImages(message, Boolean(skipImageTarget));
  return skipImageTarget && images.length ? (
    <MessageHoverActionsWithSkip {...props} target={skipImageTarget} images={images} />
  ) : (
    <MessageActions {...props} />
  );
}

function MessageHoverActionsWithSkip({
  target,
  images,
  ...props
}: MessageHoverActionsProps & {
  target: ArtifactTarget;
  images: ReturnType<typeof skippableMessageImages>;
}) {
  const save = useSave({
    save: (artifactId: string, rpc) =>
      rpc.threads.skipImage({ ...target, messageId: props.message.id, artifactId }),
    failed: imageSkipFailedLabel(),
  });
  return <MessageActions {...props} skipImage={{ ...save, images }} />;
}

function MessageActions({
  message,
  side = "end",
  speakerName,
  onReply,
  onMarkUnread,
  markedUnread = false,
  skipImage,
  onReact,
  speech,
}: MessageHoverActionsProps & {
  skipImage?: {
    run: (artifactId: string) => void;
    pending: boolean;
    images: ReturnType<typeof skippableMessageImages>;
  };
}) {
  const { t } = useLingui();
  const messagePins = useMessagePins();
  const pinned = messagePins?.ids.has(message.id) ?? false;
  const [copiedNow, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  // The text the last successful copy put on the clipboard: a message that changes during the
  // confirmation no longer shows as copied.
  const [copiedText, setCopiedText] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [reactionsOpen, setReactionsOpen] = useState(false);

  // Streaming progress bubbles keep hover free for selection / stop clicks.
  if (message.id.startsWith("progress:")) return null;
  // A send the server has not confirmed has no stored message to act on yet.
  if (isPendingSendMessage(message)) return null;

  const when = formatTimeSeparator(message.createdAt, i18n.locale || "en", {
    today: t`Today`,
    yesterday: t`Yesterday`,
  });
  let groupLabel = t`Message actions`;
  if (speakerName && when) groupLabel = t`Message actions, ${speakerName}, ${when}`;
  else if (speakerName) groupLabel = t`Message actions, ${speakerName}`;
  else if (when) groupLabel = t`Message actions, ${when}`;
  // The exact time lives in the details: beside the actions on hover or focus, in More on touch.
  const exactAt = message.createdAt;
  const sentLabel = t`Sent at`;
  const messageText = copyableMessageText(message);
  const copied = copiedNow && (copiedText === messageText || copiedText === message.id);
  // A message with nothing to copy (a lone image, say) gets no Copy button.
  const canCopy = Boolean(messageText);
  const showReact = SHOW_REACTION_BUTTON && canReactToThreadMessage(message);
  // Reply and More always show; React, Stop and Copy only sometimes.
  const railActions = 2 + Number(showReact) + Number(Boolean(speech?.speaking)) + Number(canCopy);
  const clockFitsCardRail = railActions <= CARD_RAIL_ACTIONS_WITH_CLOCK_BELOW_MD;

  function copyMessage() {
    const text = messageText;
    if (!text) return;
    void copy(text).then((ok) => {
      if (ok) setCopiedText(text);
    });
  }

  function copyMessageId() {
    void copy(message.id).then((ok) => {
      if (ok) setCopiedText(message.id);
    });
  }

  const iconButtonClass =
    "grid h-11 w-11 place-items-center text-muted-foreground transition-colors hover:text-foreground [@media(hover:hover)_and_(pointer:fine)]:h-7 [@media(hover:hover)_and_(pointer:fine)]:w-7";

  return (
    <MessageHoverMetadata pinned={moreOpen || reactionsOpen || copied || Boolean(speech?.speaking)}>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form styling the rail does not want */}
      <div
        data-testid="message-hover-actions"
        role="group"
        aria-label={groupLabel}
        className="flex items-center gap-0.5"
      >
        {exactAt ? (
          <StampTime
            at={exactAt}
            label={sentLabel}
            className={`px-1 text-label [@media(hover:none)]:hidden ${clockFitsCardRail ? "" : "max-md:in-data-card-frame:hidden"}`}
          />
        ) : null}
        {showReact ? (
          <Popover open={reactionsOpen} onOpenChange={setReactionsOpen}>
            <PopoverTrigger aria-label={t`React`} className={iconButtonClass}>
              <Smile size={15} strokeWidth={1.7} />
            </PopoverTrigger>
            <PopoverContent
              align={side === "end" ? "start" : "end"}
              className="w-auto flex-row gap-0 rounded-2xl p-1.5"
              aria-label={t`Reactions`}
            >
              {MESSAGE_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={emoji}
                  className="grid h-11 w-11 place-items-center rounded-xl text-heading1 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => {
                    setReactionsOpen(false);
                    void onReact(message, emoji);
                  }}
                >
                  {emoji}
                </button>
              ))}
            </PopoverContent>
          </Popover>
        ) : null}
        {speech?.speaking ? (
          <button
            type="button"
            aria-label={t`Stop reading aloud`}
            onClick={speech.onSpeak}
            className={iconButtonClass}
          >
            <Square size={13} strokeWidth={1.7} />
          </button>
        ) : null}
        <button
          type="button"
          aria-label={t`Reply`}
          onClick={() => onReply(message)}
          className={iconButtonClass}
        >
          <Reply size={15} strokeWidth={1.7} />
        </button>
        {canCopy ? (
          // Local addition (BondBot, 2026-11-21): Copy is one tap, not buried in the More menu.
          <button
            type="button"
            data-testid="message-copy-button"
            aria-label={copied ? t`Copied` : t`Copy`}
            onClick={copyMessage}
            className={iconButtonClass}
          >
            {copied ? <Check size={15} strokeWidth={1.7} /> : <Copy size={15} strokeWidth={1.7} />}
          </button>
        ) : null}
        <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen}>
          <DropdownMenuTrigger aria-label={t`More`} className={iconButtonClass}>
            <MoreHorizontal size={15} strokeWidth={1.7} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align={side === "end" ? "start" : "end"} className="w-auto">
            {exactAt ? (
              <DropdownMenuGroup>
                <DropdownMenuLabel data-testid="message-exact-time">
                  <StampTime at={exactAt} label={sentLabel} />
                </DropdownMenuLabel>
              </DropdownMenuGroup>
            ) : null}
            {canMarkMessageUnread(message) && !markedUnread ? (
              <DropdownMenuItem
                onClick={() => {
                  setMoreOpen(false);
                  onMarkUnread(message);
                }}
              >
                <MessageSquareDot size={14} strokeWidth={1.7} />
                <Trans>Mark as unread</Trans>
              </DropdownMenuItem>
            ) : null}
            {messagePins?.setPin && (pinned || canPinMessage(message)) ? (
              <DropdownMenuItem
                onClick={() => messagePins.setPin?.({ messageId: message.id, pinned: !pinned })}
              >
                {pinned ? <PinOff size={14} /> : <Pin size={14} />}
                {pinned ? <Trans>Unpin message</Trans> : <Trans>Pin message</Trans>}
              </DropdownMenuItem>
            ) : null}
            {skipImage
              ? skipImage.images.map((image) => (
                  <DropdownMenuItem
                    key={image.artifactId}
                    disabled={skipImage.pending}
                    onClick={() => skipImage.run(image.artifactId)}
                  >
                    <ImageOff size={14} />
                    {imageSkipActionLabel(image.name)}
                  </DropdownMenuItem>
                ))
              : null}
            <DropdownMenuItem onClick={copyMessage}>
              <Copy size={14} strokeWidth={1.7} />
              <Trans>Copy</Trans>
            </DropdownMenuItem>
            {canMarkMessageUnread(message) ? (
              <DropdownMenuItem onClick={copyMessageId}>
                <Hash size={14} strokeWidth={1.7} />
                <Trans>Copy id</Trans>
              </DropdownMenuItem>
            ) : null}
            {speech && !speech.speaking ? (
              <DropdownMenuItem
                disabled={speech.disabled}
                onClick={() => {
                  setMoreOpen(false);
                  speech.onSpeak();
                }}
              >
                <Volume2 size={14} strokeWidth={1.7} />
                <Trans>Read aloud</Trans>
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        <span role="status" className="sr-only">
          {copied ? t`Copied` : null}
        </span>
      </div>
      <CopyTextFallback
        open={copyFailed}
        onOpenChange={resetCopy}
        text={copyFailedText}
        label={t`Copy`}
      />
    </MessageHoverMetadata>
  );
}
