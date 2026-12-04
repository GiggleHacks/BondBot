// Local addition (BondBot): sound toggles with direct audition/preview buttons for every sound.
import { useTimeout } from "@rakazo/chat-ui/hooks";
import type { AccountChatPreferencesPatch } from "@rakazo/contracts";
import { Button, Label, Switch } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, Square, Volume2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { chatPreferencesQuery } from "../../lib/preferences/chat-preferences";
import type { ChatSoundKind } from "../../lib/preferences/chat-sound-mutes-pref";
import {
  mutedChatSoundsPreference,
  setChatSoundMuted,
} from "../../lib/preferences/chat-sound-mutes-pref";
import { useQueryUserId, useSave, useSpaceQueries } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import type { ChatSoundCue } from "../../lib/sounds/chat-sound-events";
import { chatSounds } from "../../lib/sounds/chat-sounds";
import { THINKING_VOICES } from "../../lib/sounds/tick-voices";

type CueRow = {
  kind: Exclude<ChatSoundKind, "thinking" | "typing">;
  cue: ChatSoundCue;
  label: string;
  description: string;
};

const CUE_ROWS: readonly CueRow[] = [
  {
    kind: "sent",
    cue: "sent",
    label: "Message sent",
    description: "Soft click when you send a message (4 variations).",
  },
  {
    kind: "tools",
    cue: "working",
    label: "Tool activity",
    description: "Subtle chime when a bot runs a tool (4 variations).",
  },
  {
    kind: "attention",
    cue: "attention",
    label: "Needs attention",
    description: "Alert tone when a bot asks a question or needs approval.",
  },
  {
    kind: "error",
    cue: "error",
    label: "Error",
    description: "Distinct alert tone when a run fails.",
  },
];

function PreviewButton({
  id,
  label,
  playingId,
  onPlay,
  compact = false,
}: {
  id: string;
  label: string;
  playingId: string | null;
  onPlay: () => void;
  compact?: boolean;
}) {
  const active = playingId === id;
  return (
    <Button
      type="button"
      variant={active ? "secondary" : "outline"}
      size={compact ? "xs" : "sm"}
      data-testid={`sound-preview-${id}`}
      aria-label={active ? `Stop ${label} preview` : `Play ${label} preview`}
      aria-pressed={active}
      onClick={onPlay}
      className="gap-1.5"
    >
      {active ? (
        <Square className="size-3 fill-current" aria-hidden="true" />
      ) : (
        <Play className="size-3 fill-current" aria-hidden="true" />
      )}
      <span>{active ? "Stop" : compact ? label : "Play"}</span>
    </Button>
  );
}

/** Master sound toggle plus per-sound switches and live preview buttons. */
export function ChatSoundSettings() {
  const queries = useSpaceQueries();
  const queryUserId = useQueryUserId();
  const queryClient = useQueryClient();
  const meRead = chatPreferencesQuery(queries, queryUserId);
  const { data: me, isLoading } = useQuery(meRead);
  const chatSave = useSave({
    save: async (chatPreferences: AccountChatPreferencesPatch, client: RpcClient) => {
      const saved = await client.preferences.update({ chatPreferences });
      queryClient.setQueryData(
        meRead.queryKey,
        (current) => current && { ...current, chatPreferences: saved.chatPreferences },
      );
    },
    stale: [meRead.queryKey],
  });
  const muted = mutedChatSoundsPreference.use();
  const masterOn = Boolean(me?.chatPreferences?.notificationSounds);
  const masterAvailable = me?.chatPreferences?.notificationSounds !== undefined;
  const masterId = useId();
  const rowId = useId();
  const [playing, setPlaying] = useState<{
    id: string;
    untilMs: number | null;
    seq: number;
  } | null>(null);
  const playingId = playing?.id ?? null;

  useTimeout(() => setPlaying(null), playing?.untilMs ?? null, playing?.seq);

  useEffect(() => () => chatSounds.stopPreview(), []);

  function audition(id: string, play: () => Promise<number>) {
    if (playingId === id) {
      chatSounds.stopPreview();
      setPlaying(null);
      return;
    }
    const seq = (playing?.seq ?? 0) + 1;
    setPlaying({ id, untilMs: null, seq });
    void play()
      .then((durationMs) => {
        setPlaying((current) => {
          if (!current || current.seq !== seq) return current;
          return durationMs > 0 ? { id, untilMs: durationMs, seq } : null;
        });
      })
      .catch(() => {
        setPlaying((current) => (current?.seq === seq ? null : current));
      });
  }

  return (
    <SettingsGroup title="Sounds" data-testid="bondbot-sounds-settings">
      {masterAvailable ? (
        <SettingsRow
          label={
            <Label htmlFor={masterId} className="text-body font-normal text-foreground">
              Play sounds while bots work
            </Label>
          }
          description="Turn all chat and alert sounds on or off for your account. Preview any sound below before enabling it."
          control={
            <Switch
              id={masterId}
              data-testid="chat-sounds-master-toggle"
              checked={masterOn}
              disabled={chatSave.pending || isLoading}
              onCheckedChange={(notificationSounds) => chatSave.run({ notificationSounds })}
            />
          }
        />
      ) : null}

      {CUE_ROWS.map((row) => {
        const enabled = !muted.includes(row.kind);
        return (
          <SettingsRow
            key={row.kind}
            label={
              <Label
                htmlFor={`${rowId}-${row.kind}`}
                className="text-body font-normal text-foreground"
              >
                {row.label}
              </Label>
            }
            description={row.description}
            control={
              <div className="flex items-center gap-2.5">
                <PreviewButton
                  id={row.kind}
                  label={row.label}
                  playingId={playingId}
                  onPlay={() => audition(row.kind, () => chatSounds.previewCue(row.cue))}
                />
                <Switch
                  id={`${rowId}-${row.kind}`}
                  data-testid={`chat-sound-${row.kind}`}
                  checked={enabled}
                  onCheckedChange={(checked) => setChatSoundMuted(row.kind, !checked)}
                />
              </div>
            }
          />
        );
      })}

      <SettingsRow
        label={
          <Label htmlFor={`${rowId}-thinking`} className="text-body font-normal text-foreground">
            Bot thinking
          </Label>
        }
        description="Quiet synthesized pulse while a bot reasons. Each bot automatically keeps one of the four voices below."
        control={
          <Switch
            id={`${rowId}-thinking`}
            data-testid="chat-sound-thinking"
            checked={!muted.includes("thinking")}
            onCheckedChange={(checked) => setChatSoundMuted("thinking", !checked)}
          />
        }
      >
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Volume2 className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {THINKING_VOICES.map((voice, index) => (
            <PreviewButton
              key={voice.id}
              id={`thinking-${voice.id}`}
              label={voice.name}
              compact
              playingId={playingId}
              onPlay={() =>
                audition(`thinking-${voice.id}`, () => chatSounds.previewVoice("thinking", index))
              }
            />
          ))}
        </div>
      </SettingsRow>

      <SettingsRow
        label={
          <Label htmlFor={`${rowId}-typing`} className="text-body font-normal text-foreground">
            Bot typing
          </Label>
        }
        description="Soft pin-drop patter while a bot writes its reply."
        control={
          <div className="flex items-center gap-2.5">
            <PreviewButton
              id="typing-pin-drop"
              label="Bot typing"
              playingId={playingId}
              onPlay={() => audition("typing-pin-drop", () => chatSounds.previewVoice("typing", 0))}
            />
            <Switch
              id={`${rowId}-typing`}
              data-testid="chat-sound-typing"
              checked={!muted.includes("typing")}
              onCheckedChange={(checked) => setChatSoundMuted("typing", !checked)}
            />
          </div>
        }
      />

      {!masterOn && masterAvailable ? (
        <p className="px-4 py-3 text-body-sm text-muted-foreground">
          Sounds are currently turned off above. Your individual choices are saved and previews
          still play when you tap Play.
        </p>
      ) : null}

      {chatSave.error ? (
        <p role="alert" className="px-4 py-3 text-body-sm text-destructive">
          Could not save sound setting.
        </p>
      ) : null}
    </SettingsGroup>
  );
}
