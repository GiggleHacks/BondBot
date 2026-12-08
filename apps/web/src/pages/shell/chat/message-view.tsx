import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useTypedText } from "@rakazo/chat-ui/hooks";
import { ChatMarkdown, LinkifiedText, withBlockMentions } from "@rakazo/chat-ui/web";
import type {
  BotAvatarSet,
  ComputerReleaseReason,
  LoginFieldInput,
  MessageBlock,
  MessageReaction,
  ThreadMessage,
} from "@rakazo/contracts";
import { consecutiveImageRun, isAttachmentAudioMimeType } from "@rakazo/contracts";
import type { ChildBotBlock, PeerExchange } from "@rakazo/core";
import {
  blocksWithoutQuoteComments,
  isPeerReceiptBlocks,
  isToolActivityBlock,
  messageAuthorName,
  otherAuthor,
  replyStamp,
} from "@rakazo/core";
import { skippedImageLabel } from "@rakazo/i18n/image-skip";
import {
  BotAvatar,
  CopyTextFallback,
  cn,
  resolvePersonaColorDef,
  useCopyText,
} from "@rakazo/ui-web";
import { Check, ChevronRight, Copy, UserRound } from "lucide-react";
import type { ComponentProps } from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CollaborationMarker } from "../../../components/ai/CollaborationMarker";
import { BuiCard } from "../../../components/ai/primitives";
import { ComputerCard } from "../../../components/computers/ComputerCard";
import { ModelSwitchNote } from "../../../components/ModelSwitchNote";
import { ArtifactFileCard } from "../../../components/messages/ArtifactFileCard";
import { AskCard } from "../../../components/messages/AskCard";
import { CloudAgentCard } from "../../../components/messages/CloudAgentCard";
import { McpAppCard } from "../../../components/messages/McpAppCard";
import { OutgoingDraftCard } from "../../../components/messages/OutgoingDraftCard";
import { StampTime } from "../../../components/messages/StampTime";
import { SubagentCard } from "../../../components/messages/SubagentCard";
import {
  LIVE_TOOL_STEP_WINDOW,
  StandaloneToolActivity,
  ToolActivityDisclosure,
  ToolOnlyNarration,
  ToolSteps,
} from "../../../components/messages/ToolActivityDisclosure";
import { ToolQuestionCard } from "../../../components/messages/ToolQuestionCard";
import { PageBlockCard } from "../../../components/pages/PageBlockCard";
import { PhoneCallCard } from "../../../components/phone-calls/PhoneCallCard";
import { SkillDraftCard } from "../../../components/teach/SkillDraftCard";
import { authClient } from "../../../lib/auth/auth";
import {
  lastToolFinishedAt,
  messagePublishedAt,
  stepsBlockTiming,
} from "../../../lib/chat/sparse-stamp-fields";
import {
  isToolOnlyNarration,
  renderableMessageBlocks,
  shouldRenderToolCard,
  toolStepCount,
} from "../../../lib/chat/tool-activity-view";
import { messageProviderLabel } from "../../../lib/integrations/messaging";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import type { PageBlock } from "../../../lib/pages/page-cards";
import { useOpenPage } from "../../../lib/pages/pages";
import { typingEffectPreference } from "../../../lib/preferences/chat-style-prefs";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { reasoningPreference } from "../../../lib/reasoning-preference";
import type { ImportSetupTarget } from "../bots/import-setup-card";
import { ImportSetupCard } from "../bots/import-setup-card";
import { QuoteWells, ReplyLine } from "./chat-context";
import { FALLBACK_BOT_COLOR, previewMessageText } from "./chat-shared";
import { FoldableText } from "./foldable-text";
import type { GalleryImage } from "./image-gallery";
import { MessageImageRow } from "./image-gallery";
import {
  AppConnectCard,
  ArtifactImage,
  ChartBlockView,
  ChoiceCard,
  McpApprovalCard,
} from "./message-cards";
import { MessageHoverActions } from "./message-hover-actions";
import { ProductsBlockView } from "./products-block";
import { RoutineEventRow } from "./routine-event-row";

/**
 * My photo beside the "You" header, or my initial when I have not set one. The session is read
 * here, not in the row: the row would redraw every message each time the session refreshes.
 */
function OwnAvatar() {
  const me = authClient.useSession().data?.user;
  const image = me?.image;
  const name = me?.name ?? me?.email;
  const [failed, setFailed] = useState(false);
  if (image && !failed) {
    return (
      <img
        src={image}
        alt=""
        width={22}
        height={22}
        onError={() => setFailed(true)}
        className="size-[22px] shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      // off-scale: the small initial inside a 22px avatar.
      className="grid size-[22px] shrink-0 place-items-center rounded-full bg-chat-user text-[11px] font-bold text-chat-user-foreground"
    >
      {(name?.trim()?.[0] ?? "Y").toUpperCase()}
    </span>
  );
}

export const MessageView = memo(function MessageView({
  artifactTarget,
  canAnswer,
  separateAnswers,
  canDismiss,
  message,
  meId,
  mentions,
  pages,
  isPageSuperseded,
  onAnswer,
  onOpenBot,
  onOpenPeerMessages,
  peerExchange,
  hideSenderLabel,
  speakerName,
  memberName,
  peerBot,
  replyParent,
  onJumpToMessage,
  onRefresh,
  onBotChanged,
  onAddRoutine,
  previousAt,
  separated,
  voiceReady,
  speaking,
  callHoldsSpeaker,
  onSpeak,
  onOpenComputer,
  onReleaseComputer,
  onOpenImportSetup,
  onOpenAgentImport,
  rpc,
  showToolActivity,
  onReply,
  onMarkUnread,
  markedUnread = false,
  onReact,
  arrivedLive = false,
}: {
  artifactTarget: ArtifactTarget;
  canAnswer: boolean;
  separateAnswers?: ReadonlySet<MessageBlock>;
  canDismiss: boolean;
  message: ThreadMessage;
  /** The signed-in person; anyone else's message is named and set apart. */
  meId?: string;
  /** Bots this reply announces, named inline in its text. */
  mentions?: readonly ChildBotBlock[];
  /** Pages saved just before this reply, drawn under its text. */
  pages?: readonly PageBlock[];
  /** Whether a later card in the chat shows the same page. */
  isPageSuperseded?: (messageId: string, block: PageBlock) => boolean;
  onAnswer: (
    message: ThreadMessage,
    text: string,
    fields?: LoginFieldInput[],
    dismiss?: boolean,
    remember?: false,
  ) => Promise<void>;
  onOpenBot: (botId: string) => void;
  onOpenPeerMessages: (peer: { peerBotId: string; peerBotName: string }) => void;
  /** The adjacent receipts represented by this peer line. */
  peerExchange?: PeerExchange;
  hideSenderLabel?: boolean;
  speakerName?: string;
  memberName?: (botId: string | undefined) => string | undefined;
  peerBot: (
    botId: string,
  ) => { name?: string; color: string; status?: string; avatarSet?: BotAvatarSet } | undefined;
  replyParent?: ThreadMessage;
  onJumpToMessage?: (messageId: string) => void;
  onRefresh: () => Promise<void>;
  onBotChanged: () => Promise<void>;
  onAddRoutine: (name: string, prompt: string) => void;
  voiceReady: boolean;
  speaking: boolean;
  /** An active call owns the speaker, so new reads wait until it ends. */
  callHoldsSpeaker: boolean;
  onSpeak: (message: ThreadMessage) => void;
  onOpenComputer: (botId?: string, takeControl?: boolean) => void;
  onReleaseComputer: (
    botId: string,
    runId: string | undefined,
    reason: ComputerReleaseReason,
  ) => Promise<void>;
  /** Opens where an imported item's setup is finished. */
  onOpenImportSetup?: (target: ImportSetupTarget) => void;
  /** Opens the agent import, for the option a first bot's opening question offers. */
  onOpenAgentImport?: () => void;
  rpc: ReturnType<typeof createSpaceRpc>;
  showToolActivity: boolean;
  /** When the previous visible chat item was posted, for a delayed reply's clock. */
  previousAt?: string;
  /** A time separator sits above this message. */
  separated?: boolean;
  onReply: (message: ThreadMessage) => void;
  onMarkUnread: (message: ThreadMessage) => void;
  markedUnread?: boolean;
  onReact: (message: ThreadMessage, reaction: MessageReaction) => Promise<void>;
  /** A finished reply that arrived while the chat was open and was not streamed, so it types in. */
  arrivedLive?: boolean;
}) {
  const { t } = useLingui();
  const isNarration =
    message.role === "bot" &&
    message.blocks.length > 0 &&
    message.blocks.every(
      (block) =>
        block.kind === "text" ||
        block.kind === "progress" ||
        block.kind === "steps" ||
        block.kind === "reasoning",
    );
  const isLive = message.id.startsWith("progress:");
  const quoteMessageId = message.id.includes(":") ? undefined : message.id;

  // Only what is drawn names the mentioned bots; copy, quote, and speech keep the original text.
  // A reply's quote comments show under their quotes, not again in its text.
  const blocks = useMemo(() => {
    const own = blocksWithoutQuoteComments(message.blocks, message.replyQuotes);
    const withMentions = mentions?.length
      ? withBlockMentions(
          own,
          mentions.map((bot) => ({ id: bot.botId, name: bot.name })),
        )
      : own;
    // A voice note's words sit under the player, not above it.
    const audio = withMentions.filter(
      (block) => block.kind === "file" && isAttachmentAudioMimeType(block.mimeType),
    );
    if (!audio.length) return withMentions;
    return [...audio, ...withMentions.filter((block) => !audio.includes(block))];
  }, [message.blocks, message.replyQuotes, mentions]);
  const openPage = useOpenPage();
  const pageCards = pages?.length ? (
    <div className="mt-3 flex flex-col gap-3">
      {pages.map((page) => (
        <PageBlockCard
          key={`${page.pageId}:${page.version}`}
          block={page}
          updated={isPageSuperseded?.(message.id, page) ?? false}
        />
      ))}
    </div>
  ) : null;
  const visibleNarrationBlocks = renderableMessageBlocks(blocks, showToolActivity);
  const replyAt = visibleReplyStamp(message, isLive, previousAt, separated);
  const renderMention = useCallback(
    (id: string) => {
      const block = mentions?.find((bot) => bot.botId === id);
      return block ? (
        <BotMention
          block={block}
          avatarSet={peerBot(id)?.avatarSet}
          color={peerBot(id)?.color}
          onOpenBot={onOpenBot}
        />
      ) : undefined;
    },
    [mentions, onOpenBot, peerBot],
  );
  const author = message.role === "user" ? otherAuthor(message.author, meId) : undefined;
  const speakerBot = message.botId ? peerBot?.(message.botId) : undefined;
  const quoteWells = message.replyQuotes?.length ? (
    <QuoteWells quotes={message.replyQuotes} own={!author} onJump={onJumpToMessage} />
  ) : null;
  const firstTextIndex = blocks.findIndex((block) => block.kind === "text");
  const quotesOnly = Boolean(quoteWells) && firstTextIndex === -1;
  const speakerColorDef = useMemo(
    () => resolvePersonaColorDef(message.botId ?? "bot", speakerBot?.color),
    [message.botId, speakerBot?.color],
  );
  // Anchored below the speaker and reply line so the rail centers on the bubble itself.
  // A message with text and attachments anchors it on its first text bubble.
  const textAnchorIndex = firstTextIndex;
  const canReadAloud =
    textAnchorIndex !== -1 ||
    message.blocks.some((block) => block.kind === "feedback_receipt" || block.kind === "products");
  const hoverAnchorIndex =
    textAnchorIndex === -1 ? blocks.findIndex((block) => block.kind === "ask") : textAnchorIndex;
  const peerReceipt = isPeerReceiptBlocks(message.blocks);
  const hoverActions = peerReceipt ? null : (
    <MessageHoverActions
      message={message}
      side={message.role === "user" ? "start" : "end"}
      speakerName={speakerName ?? author?.name}
      onReply={onReply}
      onMarkUnread={onMarkUnread}
      markedUnread={markedUnread}
      skipImageTarget={meId && message.author?.id === meId ? artifactTarget : undefined}
      onReact={onReact}
      speech={
        voiceReady && !isLive && canReadAloud && message.role !== "user"
          ? { speaking, disabled: callHoldsSpeaker && !speaking, onSpeak: () => onSpeak(message) }
          : undefined
      }
    />
  );
  const messageContext = (
    <>
      {hideSenderLabel ? null : speakerName ? (
        <div
          className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight"
          dir="auto"
          style={{ color: speakerColorDef.hex }}
        >
          <BotAvatar
            color={speakerBot?.color ?? FALLBACK_BOT_COLOR}
            avatarSet={speakerBot?.avatarSet}
            identity={message.botId}
            size={22}
          />
          {speakerName}
        </div>
      ) : author ? (
        <div
          className="mb-1.5 text-body-sm font-semibold tracking-tight text-muted-foreground"
          dir="auto"
        >
          {author.name}
        </div>
      ) : message.role === "user" && !isPeerReceiptBlocks(message.blocks) ? (
        <div
          data-testid="own-sender-label"
          className="mb-1.5 flex items-center gap-2 text-body-sm font-semibold tracking-tight text-foreground"
          dir="auto"
        >
          <OwnAvatar />
          You
        </div>
      ) : null}
      {quotesOnly ? (
        <div className="flex justify-end">
          <div className="relative flex w-fit max-w-full justify-end [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap">
            <div
              data-testid="message-user-bubble"
              className={cn(
                "max-w-full rounded-2xl p-2 text-body-lg",
                author ? "bg-muted text-foreground/90" : "bg-chat-user text-chat-user-foreground",
              )}
            >
              {quoteWells}
            </div>
            {hoverActions}
          </div>
        </div>
      ) : null}
      <ReplyLine
        target={artifactTarget}
        message={message}
        fallbackText={replyParent ? previewMessageText(replyParent) : undefined}
        author={messageAuthorName(
          {
            role: message.replyPreview?.role ?? replyParent?.role,
            botId: message.replyPreview?.botId ?? replyParent?.botId,
            author: message.replyPreview?.author ?? replyParent?.author,
          },
          meId,
          (botId) => (botId ? peerBot(botId)?.name : undefined) ?? memberName?.(botId),
          { you: t`You`, bot: t`Bot` },
        )}
        onJump={onJumpToMessage}
      />
    </>
  );
  if (isNarration) {
    if (visibleNarrationBlocks.length === 0) return null;
    if (isToolOnlyNarration(message.blocks, showToolActivity)) {
      return (
        <>
          {messageContext}
          <div className="relative">
            <ToolOnlyNarration blocks={visibleNarrationBlocks} live={isLive} />
            {hoverActions}
          </div>
        </>
      );
    }
    return (
      <>
        {messageContext}
        <div className="relative w-fit max-w-full [@media(hover:none)]:w-full">
          <div className="flex w-fit max-w-full justify-start gap-2 [@media(hover:none)]:w-full">
            <div
              data-testid="message-bot-bubble"
              className="max-w-full space-y-2.5 rounded-2xl bg-muted px-4 py-2.5 text-body-lg text-foreground"
              dir="auto"
            >
              {visibleNarrationBlocks.map((block, i) => {
                if (block.kind === "steps") {
                  return (
                    <ToolActivityDisclosure
                      key={i}
                      live={isLive}
                      stepCount={toolStepCount(block.steps)}
                      durationMs={block.durationMs}
                      steps={block.steps}
                      timing={stepsBlockTiming(block, isLive)}
                    >
                      <ToolSteps
                        steps={block.steps}
                        currentIndex={isLive ? block.steps.length - 1 : undefined}
                        limit={isLive ? LIVE_TOOL_STEP_WINDOW : undefined}
                      />
                    </ToolActivityDisclosure>
                  );
                }
                if (block.kind === "text" || block.kind === "progress") {
                  return (
                    <div
                      key={i}
                      data-quote-message-id={block.kind === "text" ? quoteMessageId : undefined}
                    >
                      <TypedMarkdown
                        text={block.text}
                        streaming={block.kind === "progress"}
                        typeIn={arrivedLive}
                        renderMention={renderMention}
                        onOpenPage={openPage}
                      />
                    </div>
                  );
                }
                if (block.kind === "reasoning") {
                  return <ReasoningBlock key={i} reasoning={block.reasoning} live={isLive} />;
                }
                return null;
              })}
            </div>
            {replyAt ? (
              <StampTime at={replyAt} label={t`Replied at`} className="self-end pb-1 text-label" />
            ) : null}
          </div>
          {hoverActions}
        </div>
        {pageCards}
      </>
    );
  }
  return (
    <>
      {messageContext}
      <div className="relative flex flex-col gap-2">
        {blocks.map((block, i) => {
          if (block.kind === "steps" && shouldRenderToolCard(block, showToolActivity)) {
            return (
              <StandaloneToolActivity
                key={i}
                live={isLive}
                steps={block.steps}
                stepCount={toolStepCount(block.steps)}
                durationMs={block.durationMs}
                timing={stepsBlockTiming(block, isLive)}
              />
            );
          }
          if (isToolActivityBlock(block)) return null;
          if (block.kind === "handoff") {
            const from = memberName?.(block.fromBotId) ?? t`bot`;
            const to = memberName?.(block.toBotId) ?? t`bot`;
            return (
              <div
                key={i}
                className="flex items-center justify-center gap-2 py-1 text-body text-muted-foreground"
              >
                <span>
                  ↪ {to} ← {from}
                </span>
                <span>{block.text}</span>
              </div>
            );
          }
          if (block.kind === "bot_message_sent" || block.kind === "bot_message_received") {
            const sent = block.kind === "bot_message_sent";
            if (
              i !==
              blocks.findIndex(
                (b) => b.kind === "bot_message_sent" || b.kind === "bot_message_received",
              )
            )
              return null;
            const peer = peerExchange?.peerBotName ?? (sent ? block.toBotName : block.fromBotName);
            const peerBotId = sent ? block.toBotId : block.fromBotId;
            const count = peerExchange?.count ?? 1;
            const label =
              count > 1
                ? t`${plural(count, { one: `# message with ${peer}`, other: `# messages with ${peer}` })}`
                : sent
                  ? t`Messaged ${peer}`
                  : t`Message from ${peer}`;
            return (
              <CollaborationMarker
                key={i}
                peerName={peer}
                color={peerBot(peerBotId)?.color ?? FALLBACK_BOT_COLOR}
                avatarSet={peerBot(peerBotId)?.avatarSet}
                identity={peerBotId}
                label={label}
                onClick={() => onOpenPeerMessages({ peerBotId, peerBotName: peer })}
              />
            );
          }
          if (block.kind === "channel_message") {
            return (
              <div
                key={i}
                className="flex items-center justify-center gap-2 py-1 text-body text-muted-foreground"
              >
                <span className="shrink-0">
                  {messageProviderLabel(block.provider, block.transport)}
                </span>
                <span>
                  {block.fromLabel}: {block.text}
                </span>
              </div>
            );
          }
          if (block.kind === "model_switch") {
            return (
              <ModelSwitchNote
                key={i}
                provider={block.provider}
                modelId={block.modelId}
                thinkingLevel={block.thinkingLevel}
                createdAt={message.createdAt}
              />
            );
          }
          if (block.kind === "routine_event") {
            return <RoutineEventRow key={i} block={block} botId={message.botId} rpc={rpc} />;
          }
          if (block.kind === "meta") {
            return (
              <div
                key={i}
                className="flex items-center justify-center gap-2 py-1 text-body text-muted-foreground"
              >
                <span className="text-warning">◷</span>
                <span>{block.text}</span>
              </div>
            );
          }
          if (block.kind === "progress") {
            return (
              <div
                key={i}
                className="flex w-fit max-w-full justify-start [@media(hover:none)]:w-full"
              >
                <div
                  data-testid="message-bot-bubble"
                  className="max-w-full rounded-2xl bg-muted px-4 py-2.5 text-body-lg text-foreground"
                  dir="auto"
                >
                  <TypedMarkdown
                    text={block.text}
                    streaming
                    renderMention={renderMention}
                    onOpenPage={openPage}
                  />
                </div>
              </div>
            );
          }
          if (block.kind === "reasoning") {
            return <ReasoningBlock key={i} reasoning={block.reasoning} live={isLive} />;
          }
          if (block.kind === "subagent") {
            const { botId } = message;
            // A saved running card is a background helper's; a live one belongs to this turn.
            const onStop =
              botId && !message.id.startsWith("subagent:")
                ? () => rpc.threads.stopHelper({ botId, messageId: message.id })
                : undefined;
            return <SubagentCard key={i} block={block} onStop={onStop} />;
          }
          if (block.kind === "child_bot") {
            return (
              <div key={i} className="flex items-center gap-1.5 text-body-lg">
                <BotMention
                  block={block}
                  color={peerBot(block.botId)?.color}
                  avatarSet={peerBot(block.botId)?.avatarSet}
                  onOpenBot={onOpenBot}
                />
                {block.status === "created" ? null : (
                  <span className="text-muted-foreground">
                    {block.status === "archived" ? <Trans>archived</Trans> : <Trans>deleted</Trans>}
                  </span>
                )}
              </div>
            );
          }
          if (block.kind === "choice") {
            const botId = "botId" in artifactTarget ? artifactTarget.botId : message.botId;
            if (!botId) return null;
            return <ChoiceCard key={i} botId={botId} block={block} onBotChanged={onBotChanged} />;
          }
          if (block.kind === "app_connect") {
            const botId = "botId" in artifactTarget ? artifactTarget.botId : message.botId;
            if (!botId) return null;
            return (
              <div key={i} className="flex justify-start">
                <AppConnectCard
                  botId={botId}
                  threadId={message.threadId}
                  messageId={message.id}
                  block={block}
                />
              </div>
            );
          }
          if (block.kind === "page") {
            return (
              <PageBlockCard
                key={i}
                block={block}
                updated={isPageSuperseded?.(message.id, block) ?? false}
              />
            );
          }
          if (block.kind === "products") return <ProductsBlockView key={i} items={block.items} />;
          if (block.kind === "chart") {
            return (
              <div key={i} className="flex justify-start">
                <ChartBlockView name={block.name} spec={block.spec} data={block.data} />
              </div>
            );
          }
          if (block.kind === "app") {
            return (
              <div key={i} className="flex justify-start">
                <McpAppCard block={block} target={artifactTarget} />
              </div>
            );
          }
          if (block.kind === "tool_question") {
            return (
              <div key={i} className="flex justify-start">
                <ToolQuestionCard
                  block={block}
                  messageId={message.id}
                  target={artifactTarget}
                  canAnswer={canAnswer}
                />
              </div>
            );
          }
          if (block.kind === "feedback_receipt") {
            return (
              <BuiCard
                key={i}
                data-testid="feedback-receipt"
                className="grid min-w-0 gap-1.5 px-4 py-3"
              >
                <div className="font-medium text-label">
                  {block.reportKind === "bug" ? (
                    <Trans>Bug report sent</Trans>
                  ) : (
                    <Trans>Feedback sent</Trans>
                  )}
                </div>
                <p dir="auto" className="whitespace-pre-wrap wrap-anywhere text-body">
                  {block.description}
                </p>
                <div className="wrap-anywhere text-caption text-muted-foreground">
                  <Trans>Receipt {block.reportId}</Trans>
                </div>
              </BuiCard>
            );
          }
          if (block.kind === "import_setup") {
            return (
              <div key={i} className="flex justify-start">
                <ImportSetupCard
                  botId={"botId" in artifactTarget ? artifactTarget.botId : message.botId}
                  block={block}
                  onOpen={onOpenImportSetup}
                />
              </div>
            );
          }
          if (block.kind === "mcp_approval") {
            const botId = "botId" in artifactTarget ? artifactTarget.botId : message.botId;
            if (!botId) return null;
            return (
              <div key={i} className="flex justify-start">
                <McpApprovalCard
                  botId={botId}
                  threadId={message.threadId}
                  messageId={message.id}
                  block={block}
                />
              </div>
            );
          }
          if (block.kind === "image") {
            // A message's pictures sit in one row, so only the first of a run draws it.
            const run = consecutiveImageRun(blocks, i);
            if (!run) return null;
            const pictures: GalleryImage[] = run.map((next) => ({
              artifactId: next.artifactId,
              name: next.name,
              target: artifactTarget,
            }));
            return (
              <div
                key={i}
                className={cn(
                  "flex flex-col gap-1",
                  message.role === "user" ? "items-end" : "items-start",
                )}
              >
                {pictures.length === 1 ? (
                  <ArtifactImage
                    target={artifactTarget}
                    artifactId={block.artifactId}
                    name={block.name}
                  />
                ) : (
                  <MessageImageRow images={pictures} />
                )}
                {run
                  .filter((image) => image.skipModel)
                  .map((image) => (
                    <span
                      key={image.artifactId}
                      className="max-w-full wrap-anywhere text-label text-muted-foreground"
                    >
                      {skippedImageLabel(image.name)}
                    </span>
                  ))}
              </div>
            );
          }
          if (block.kind === "file") {
            return (
              <div key={i} className="flex justify-start">
                <ArtifactFileCard
                  target={artifactTarget}
                  artifactId={block.artifactId}
                  name={block.name}
                  mimeType={block.mimeType}
                  size={block.size}
                  fromUser={message.role === "user"}
                />
              </div>
            );
          }
          if (block.kind === "text" && message.role === "user") {
            // User bubbles stay literal text on web and mobile. Only explicit URLs,
            // email addresses and page links are links, so a sent address is tappable
            // without formatting bold or headings.
            return (
              <div
                key={i}
                className="relative flex w-fit max-w-full justify-start [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap"
              >
                <div
                  data-testid="message-user-bubble"
                  data-quote-message-id={quoteMessageId}
                  className={cn(
                    "max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl px-4 py-2.5 text-body-lg",
                    author
                      ? "bg-muted text-foreground/90"
                      : "bg-chat-user text-chat-user-foreground",
                  )}
                  dir="auto"
                >
                  {i === firstTextIndex ? quoteWells : null}
                  <FoldableText text={block.text}>
                    <LinkifiedText onOpenPage={openPage}>{block.text}</LinkifiedText>
                  </FoldableText>
                </div>
                {i === hoverAnchorIndex ? hoverActions : null}
              </div>
            );
          }
          if (block.kind === "text") {
            return (
              <div
                key={i}
                className="relative flex w-fit max-w-full justify-start [@media(hover:none)]:w-full [@media(hover:none)]:flex-wrap"
              >
                <div
                  data-testid="message-bot-bubble"
                  className="max-w-full rounded-2xl bg-muted px-4 py-2.5 text-body-lg text-foreground"
                  dir="auto"
                >
                  <div data-quote-message-id={quoteMessageId}>
                    <TypedMarkdown
                      text={block.text}
                      typeIn={arrivedLive}
                      renderMention={renderMention}
                      onOpenPage={openPage}
                    />
                  </div>
                </div>
                {i === hoverAnchorIndex ? hoverActions : null}
              </div>
            );
          }
          if (block.kind === "card") {
            return (
              <div key={i} className="flex justify-start">
                <div className="flex flex-col gap-2 rounded-2xl bg-muted px-5 py-4">
                  {block.lines.map((line) => (
                    <div key={line.k} className="flex items-baseline gap-2.5 text-body-lg">
                      <span className="text-success">✓</span>
                      <span className="font-semibold text-foreground">{line.k}</span>
                      <span className="text-muted-foreground">→</span>
                      <span>{line.v}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          }
          if (block.kind === "ask") {
            return (
              <div key={i} className="relative w-full min-w-0">
                {block.outgoingDraft ? (
                  <OutgoingDraftCard
                    block={block}
                    message={message}
                    target={artifactTarget}
                    canAnswer={canAnswer}
                  />
                ) : (
                  <AskCard
                    block={block}
                    answerIsSeparate={separateAnswers?.has(block)}
                    canAnswer={canAnswer}
                    canDismiss={canDismiss}
                    onAnswer={(text, fields, remember) =>
                      onAnswer(message, text, fields, undefined, remember)
                    }
                    onDismiss={() => onAnswer(message, "", undefined, true)}
                    rpc={rpc}
                    onOpenAgentImport={onOpenAgentImport}
                  />
                )}
                {i === hoverAnchorIndex ? hoverActions : null}
              </div>
            );
          }
          if (block.kind === "cloud_agent") return <CloudAgentCard key={i} block={block} />;
          if (block.kind === "skill_draft") {
            return (
              <div key={`${i}:${block.skillId}`} className="flex justify-start">
                <SkillDraftCard block={block} onRefresh={onRefresh} onAddRoutine={onAddRoutine} />
              </div>
            );
          }
          if (block.kind === "phone_call")
            return <PhoneCallCard key={block.callId} block={block} />;
          if (block.kind === "computer") {
            return (
              <ComputerCard
                key={i}
                block={block}
                botId={message.botId}
                runId={message.runId}
                onOpen={onOpenComputer}
                onRelease={onReleaseComputer}
              />
            );
          }
          return null;
        })}
        {hoverAnchorIndex === -1 && !quotesOnly ? hoverActions : null}
      </div>
      {pageCards}
    </>
  );
});

/** A bot named inline in its color. A deleted, archived, or missing bot keeps only its name. */
function BotMention({
  block,
  color,
  avatarSet,
  onOpenBot,
}: {
  block: ChildBotBlock;
  color: string | undefined;
  avatarSet?: BotAvatarSet;
  onOpenBot: (botId: string) => void;
}) {
  const live = block.status === "created" && color;
  const name = (
    <span
      dir="auto"
      className="font-medium"
      style={live ? { color: resolvePersonaColorDef(block.botId, color).hex } : undefined}
    >
      {block.name}
    </span>
  );
  if (!live) {
    return (
      <span data-testid="bot-mention" className="inline-flex items-baseline gap-1.5">
        <UserRound className="size-4 self-center text-muted-foreground" aria-hidden="true" />
        {name}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-testid="bot-mention"
      onClick={() => onOpenBot(block.botId)}
      className="-mx-1 inline-flex items-baseline gap-1.5 rounded-md px-1 transition-colors hover:bg-accent"
    >
      <span className="self-center">
        <BotAvatar avatarSet={avatarSet} color={color} identity={block.botId} size={18} />
      </span>
      {name}
    </button>
  );
}

/**
 * Reply text, typed out in a quick burst while it streams in, or once when a finished reply
 * arrives while the chat is open. Whether to type in is fixed when it first shows, so a reply
 * that has typed out never types again.
 */
function TypedMarkdown({
  text,
  streaming = false,
  typeIn = false,
  renderMention,
  onOpenPage,
}: {
  text: string;
  streaming?: boolean;
  typeIn?: boolean;
} & Pick<ComponentProps<typeof ChatMarkdown>, "renderMention" | "onOpenPage">) {
  const typingEffect = typingEffectPreference.use();
  const [typesIn] = useState(typeIn);
  const shown = useTypedText(text, typingEffect && (streaming || typesIn));
  return (
    <ChatMarkdown
      streaming={streaming || shown.length < text.length}
      renderMention={renderMention}
      onOpenPage={onOpenPage}
    >
      {shown}
    </ChatMarkdown>
  );
}

/** The model's reasoning for a turn: small grey text, open by default, tap the heading to fold it (local addition). */
export function ReasoningBlock({ reasoning, live = false }: { reasoning: string; live?: boolean }) {
  const { t } = useLingui();
  const show = reasoningPreference.use();
  const typingEffect = typingEffectPreference.use();
  const shown = useTypedText(reasoning, typingEffect && live);
  const [open, setOpen] = useState(true);
  const [copied, copy, copyFailed, resetCopy, copyFailedText] = useCopyText();
  const box = useRef<HTMLDivElement>(null);
  // While it streams, follow the newest line.
  useEffect(() => {
    if (live && open && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [shown, live, open]);
  if (!show) return null;
  return (
    <div className="group/reasoning w-full max-w-full" data-chat-part="reasoning">
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-chat-part-toggle
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-1 rounded-md py-0.5 text-body-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ChevronRight className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
          <span>{live ? "Thinking…" : "Reasoning"}</span>
        </button>
        <button
          type="button"
          data-testid="reasoning-copy-button"
          aria-label={copied ? t`Copied` : t`Copy reasoning`}
          onClick={() => void copy(reasoning)}
          className="grid size-7 place-items-center rounded-md text-muted-foreground transition-opacity hover:text-foreground [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:focus-visible:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-hover/reasoning:opacity-100"
        >
          {copied ? <Check size={15} strokeWidth={1.7} /> : <Copy size={15} strokeWidth={1.7} />}
        </button>
        <span role="status" className="sr-only">
          {copied ? t`Copied` : null}
        </span>
      </div>
      {open ? (
        <div
          ref={box}
          dir="auto"
          data-chat-part-body
          className="mt-0.5 max-h-[50vh] overflow-y-auto whitespace-pre-wrap border-s-2 border-border ps-3 text-body-sm leading-relaxed text-muted-foreground"
        >
          {shown}
        </div>
      ) : null}
      <CopyTextFallback
        open={copyFailed}
        onOpenChange={resetCopy}
        text={copyFailedText}
        label={t`Copy reasoning`}
      />
    </div>
  );
}

/** A reply's own clock: only when it lands apart from its tool anchor or after a pause. */
export function visibleReplyStamp(
  message: ThreadMessage,
  live: boolean,
  previousAt: string | undefined,
  separated: boolean | undefined,
): string | null {
  if (live || message.role !== "bot" || !message.blocks.some((block) => block.kind === "text")) {
    return null;
  }
  const at = replyStamp(
    { publishedAt: messagePublishedAt(message) },
    { toolFinishedAt: lastToolFinishedAt(message.blocks), previousItemAt: previousAt },
  );
  if (!at) return null;
  // The separator above already shows this minute.
  const minute = (iso: string) => Math.floor(new Date(iso).getTime() / 60_000);
  return separated && message.createdAt && minute(at) === minute(message.createdAt) ? null : at;
}
