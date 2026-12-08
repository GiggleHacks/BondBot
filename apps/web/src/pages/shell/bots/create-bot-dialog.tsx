import { Trans, useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, ComputerMode, Space, ThinkingLevel } from "@rakazo/contracts";
import { BOT_AVATAR_SET_LIST, BOT_COLORS, BOT_NAME_MAX_LENGTH } from "@rakazo/contracts";
import type { NewBotLook } from "@rakazo/core";
import {
  botModelState,
  chooseSpaceId,
  newBotLook,
  newBotLookInput,
  newBotPreviewIdentity,
} from "@rakazo/core";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import { thinkingLevelLabel } from "@rakazo/i18n/thinking-level";
import {
  BotAvatar,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  OptionSelect,
  Switch,
} from "@rakazo/ui-web";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { NewBotVpnChoice } from "../../../components/vpn/CreateBotVpnField";
import { CreateBotVpnField } from "../../../components/vpn/CreateBotVpnField";
import { primeBotCreateAudio } from "../../../lib/fx/bot-create-sounds";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { ChatModelPicker } from "../chat/chat-model-picker";
import type { ComputerVpnController } from "../use-computer-vpn";

export const CREATE_BOT_MAX_QUANTITY = 4;
const QUANTITIES = [1, 2, 3, 4] as const;

export interface CreateBotDialogInput {
  name: string;
  color: string;
  /** Reserve the logo preview's persistent seed through creation and retries. */
  id?: string;
  /** The organic family the preview drew; omitted when a studio shape is picked. */
  avatarFamily?: number;
  /** Set when a style other than the account's was picked. */
  chosenAvatarSet?: BotAvatarSet;
  /** The chosen space, when it is not the current one. */
  spaceId?: string;
  /** Set to "dedicated" for Own computer or "team" for shared computer. */
  computerMode?: ComputerMode;
  /** Optional model override; omitted when following the Space default. */
  modelProvider?: string;
  modelId?: string;
  modelCredentialId?: string | null;
  /** Optional effort/thinking level override. */
  thinkingLevel?: ThinkingLevel;
  /** Set when the bot should start on its own computer behind this VPN. */
  vpn?: {
    profile: string;
    locked: boolean;
    fallbackProfiles?: string[];
    autoFallback?: boolean;
  };
}

interface BotDraftRow {
  look: NewBotLook;
  name: string;
  nameEdited: boolean;
  created: boolean;
}

interface ModelOverride {
  modelProvider?: string;
  modelId?: string;
  modelCredentialId?: string | null;
  thinkingLevel?: ThinkingLevel;
}

function pickDistinctColor(used: ReadonlySet<string>): string {
  const candidates = BOT_COLORS.filter((color) => !used.has(color.toLowerCase()));
  const pool = candidates.length > 0 ? candidates : BOT_COLORS;
  return pool[Math.floor(Math.random() * pool.length)]!;
}

function nextPaletteColor(current: string): string {
  const index = BOT_COLORS.findIndex((color) => color.toLowerCase() === current.toLowerCase());
  return BOT_COLORS[(index + 1) % BOT_COLORS.length]!;
}

function autoBotName(base: string, index: number): string {
  const trimmed = base.trim();
  if (!trimmed) return "";
  const suffix = ` ${index + 1}`;
  const head = trimmed.slice(0, Math.max(0, BOT_NAME_MAX_LENGTH - suffix.length)).trimEnd();
  return head ? `${head}${suffix}` : `${index + 1}`;
}

function makeInitialRows(): BotDraftRow[] {
  const rows: BotDraftRow[] = [];
  const usedColors = new Set<string>();
  for (let i = 0; i < CREATE_BOT_MAX_QUANTITY; i += 1) {
    const base = newBotLook();
    const color = i === 0 ? base.color : pickDistinctColor(usedColors);
    usedColors.add(color.toLowerCase());
    rows.push({
      look: { ...base, color },
      name: "",
      nameEdited: false,
      created: false,
    });
  }
  return rows;
}

/** Mounted only while open; the parent unmounts it from `onCancel` or after `onCreate`. */
export function CreateBotDialog({
  avatarSet: accountSet,
  spaces = [],
  currentSpaceId = null,
  vpn,
  onCancel,
  onCreate,
}: {
  /** The account's set: the new bot takes it unless another is picked here. */
  avatarSet: BotAvatarSet;
  spaces?: readonly Space[];
  currentSpaceId?: string | null;
  vpn?: ComputerVpnController;
  onCancel: () => void;
  onCreate: (
    inputs: CreateBotDialogInput[],
    client: RpcClient,
    onItemCreated?: (index: number) => void,
  ) => Promise<void>;
}) {
  const { t } = useLingui();
  const hasQueryClient = useContext(QueryClientContext) !== null;
  const spaceSelectId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [baseName, setBaseName] = useState("");
  const [spaceId, setSpaceId] = useState(() => chooseSpaceId(null, spaces, currentSpaceId));
  useEffect(() => {
    if (spaces.length === 0) return;
    setSpaceId((current) => chooseSpaceId(current, spaces, currentSpaceId));
  }, [spaces, currentSpaceId]);
  const [quantity, setQuantity] = useState<(typeof QUANTITIES)[number]>(1);
  const [rows, setRows] = useState<BotDraftRow[]>(makeInitialRows);
  const [pickedSet, setPickedSet] = useState<BotAvatarSet>();
  const avatarSet = pickedSet ?? accountSet;
  const [ownComputer, setOwnComputer] = useState(false);
  const [vpnAutoOwnComputer, setVpnAutoOwnComputer] = useState(false);
  const [vpnChoice, setVpnChoice] = useState<NewBotVpnChoice>({ profile: null, locked: false });
  const [modelOverride, setModelOverride] = useState<ModelOverride>({});

  const save = useSave({
    save: async (
      payload: { items: CreateBotDialogInput[]; rowIndices: number[] },
      client: RpcClient,
    ) => {
      await onCreate(payload.items, client, (offset) => {
        const createdIndex = payload.rowIndices[offset];
        if (createdIndex === undefined) return;
        setRows((current) =>
          current.map((row, idx) => (idx === createdIndex ? { ...row, created: true } : row)),
        );
      });
    },
    closesScreen: true,
  });
  const submitting = save.pending;
  const error = save.error ? errorText(save.error, t`Could not create bot`) : null;
  const { botsLocked } = useMemberLimits(spaceId);
  const activeRows = rows.slice(0, quantity);
  const pendingRows = activeRows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => !row.created);

  const canSubmit =
    !submitting &&
    !botsLocked &&
    pendingRows.length > 0 &&
    (quantity === 1
      ? baseName.trim().length > 0
      : pendingRows.every(({ row }) => row.name.trim().length > 0));

  function handleBaseNameChange(nextBase: string) {
    setBaseName(nextBase);
    setRows((current) =>
      current.map((row, index) =>
        row.created || row.nameEdited ? row : { ...row, name: autoBotName(nextBase, index) },
      ),
    );
  }

  function handleQuantityChange(nextQuantity: (typeof QUANTITIES)[number]) {
    if (nextQuantity === quantity || submitting) return;
    setQuantity(nextQuantity);
    if (nextQuantity > 1) {
      setRows((current) =>
        current.map((row, index) =>
          row.created || row.nameEdited ? row : { ...row, name: autoBotName(baseName, index) },
        ),
      );
    }
  }

  function handlePrimaryColorChange(color: string) {
    setRows((current) => {
      const next = current.map((row, index) =>
        index === 0 && !row.created ? { ...row, look: { ...row.look, color } } : row,
      );
      // Keep bots 2..4 distinct from Bot 1's newly picked color.
      const used = new Set<string>([color.toLowerCase()]);
      return next.map((row, index) => {
        if (index === 0) return row;
        const currentColor = row.look.color.toLowerCase();
        if (!row.created && used.has(currentColor)) {
          const replacement = pickDistinctColor(used);
          used.add(replacement.toLowerCase());
          return { ...row, look: { ...row.look, color: replacement } };
        }
        used.add(currentColor);
        return row;
      });
    });
  }

  function handleRowColorCycle(index: number) {
    setRows((current) =>
      current.map((row, idx) =>
        idx === index && !row.created
          ? { ...row, look: { ...row.look, color: nextPaletteColor(row.look.color) } }
          : row,
      ),
    );
  }

  function handleVpnChange(next: NewBotVpnChoice) {
    setVpnChoice(next);
    if (next.profile) {
      if (!ownComputer) {
        setOwnComputer(true);
        setVpnAutoOwnComputer(true);
      }
    } else {
      setVpnAutoOwnComputer(false);
    }
  }

  function handleOwnComputerChange(checked: boolean) {
    setOwnComputer(checked);
    setVpnAutoOwnComputer(false);
    if (!checked && vpnChoice.profile) {
      setVpnChoice({ profile: null, locked: false, fallbackProfiles: [], autoFallback: false });
    }
  }

  function create() {
    if (!canSubmit) return;
    primeBotCreateAudio();
    const computerMode: ComputerMode = ownComputer || vpnChoice.profile ? "dedicated" : "team";
    const items: CreateBotDialogInput[] = pendingRows.map(({ row, index }) => {
      const rowName = quantity === 1 && index === 0 ? baseName.trim() : row.name.trim();
      return {
        name: rowName,
        ...newBotLookInput(avatarSet, row.look),
        ...(avatarSet === accountSet ? {} : { chosenAvatarSet: avatarSet }),
        ...(spaceId && spaceId !== currentSpaceId ? { spaceId } : {}),
        computerMode,
        ...(modelOverride.modelProvider && modelOverride.modelId
          ? {
              modelProvider: modelOverride.modelProvider,
              modelId: modelOverride.modelId,
              modelCredentialId: modelOverride.modelCredentialId ?? null,
            }
          : {}),
        ...(modelOverride.thinkingLevel ? { thinkingLevel: modelOverride.thinkingLevel } : {}),
        ...(vpnChoice.profile
          ? {
              vpn: {
                profile: vpnChoice.profile,
                locked: vpnChoice.locked,
                ...(vpnChoice.fallbackProfiles?.length
                  ? { fallbackProfiles: vpnChoice.fallbackProfiles }
                  : {}),
                ...(vpnChoice.autoFallback ? { autoFallback: true } : {}),
              },
            }
          : {}),
      };
    });
    save.run({
      items,
      rowIndices: pendingRows.map(({ index }) => index),
    });
  }

  const primaryRow = rows[0]!;
  const primaryIdentity = newBotPreviewIdentity(avatarSet, primaryRow.look);
  const styleOptions = useMemo(
    () =>
      BOT_AVATAR_SET_LIST.map((set) => ({
        value: set.id,
        label: set.name,
        icon: (
          <span className="inline-flex size-4.5 shrink-0 items-center justify-center overflow-hidden [&_svg]:size-full">
            <BotAvatar
              color={primaryRow.look.color}
              avatarSet={set.id}
              identity={newBotPreviewIdentity(set.id, primaryRow.look)}
              activity="idle"
              size={18}
            />
          </span>
        ),
      })),
    [primaryRow.look],
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        initialFocus={nameRef}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        data-testid="create-bot-dialog"
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-center">
              <Trans>New bot</Trans>
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-center gap-3 py-1">
            {quantity === 1 ? (
              <BotAvatar
                color={primaryRow.look.color}
                identity={primaryIdentity}
                size={84}
                avatarSet={avatarSet}
              />
            ) : (
              activeRows.map((row, index) => (
                <button
                  key={row.look.id}
                  type="button"
                  disabled={row.created || submitting}
                  onClick={() => handleRowColorCycle(index)}
                  title={t`Click to change color`}
                  aria-label={t`Bot ${index + 1} avatar preview`}
                  className="rounded-2xl p-1 transition-transform hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <BotAvatar
                    color={row.look.color}
                    identity={newBotPreviewIdentity(avatarSet, row.look)}
                    size={52}
                    avatarSet={avatarSet}
                  />
                </button>
              ))
            )}
          </div>
          {spaces.length > 1 ? (
            <Field>
              <FieldLabel htmlFor={spaceSelectId}>
                <Trans>Space</Trans>
              </FieldLabel>
              <OptionSelect
                id={spaceSelectId}
                value={spaceId}
                onValueChange={setSpaceId}
                options={spaces.map((space) => ({ value: space.id, label: space.name }))}
                data-testid="create-bot-space"
              />
            </Field>
          ) : null}
          <Input
            ref={nameRef}
            aria-label={t`Name`}
            placeholder={t`Name your Bot`}
            value={baseName}
            maxLength={BOT_NAME_MAX_LENGTH}
            disabled={submitting}
            onChange={(event) => handleBaseNameChange(event.target.value)}
            className="text-center"
          />

          <div className="flex items-center justify-between gap-3">
            <FieldLabel>
              <Trans>Quantity</Trans>
            </FieldLabel>
            <fieldset
              aria-label={t`Quantity`}
              data-testid="create-bot-quantity"
              className="m-0 inline-flex rounded-lg border border-input bg-muted/40 p-0.5"
            >
              {QUANTITIES.map((count) => {
                const selected = quantity === count;
                return (
                  <button
                    key={count}
                    type="button"
                    disabled={submitting}
                    aria-pressed={selected}
                    data-testid={`create-bot-quantity-${count}`}
                    onClick={() => handleQuantityChange(count)}
                    className={cn(
                      "min-w-8 rounded-md px-2.5 py-1 text-body-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                      selected
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {count}
                  </button>
                );
              })}
            </fieldset>
          </div>

          {quantity > 1 ? (
            <div className="space-y-2" data-testid="create-bot-names-list">
              {activeRows.map((row, index) => (
                <div key={row.look.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={row.created || submitting}
                    onClick={() => handleRowColorCycle(index)}
                    aria-label={t`Change color for bot ${index + 1}`}
                    title={t`Click to cycle color`}
                    className="relative flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <BotAvatar
                      color={row.look.color}
                      identity={newBotPreviewIdentity(avatarSet, row.look)}
                      size={22}
                      avatarSet={avatarSet}
                    />
                  </button>
                  <Input
                    aria-label={t`Bot ${index + 1} name`}
                    data-testid={`create-bot-name-${index}`}
                    placeholder={t`Bot ${index + 1}`}
                    value={row.name}
                    maxLength={BOT_NAME_MAX_LENGTH}
                    disabled={row.created || submitting}
                    onChange={(event) => {
                      const value = event.target.value;
                      setRows((current) =>
                        current.map((entry, idx) =>
                          idx === index ? { ...entry, name: value, nameEdited: true } : entry,
                        ),
                      );
                    }}
                  />
                  {row.created ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-emerald-500">
                      <Check className="size-3.5" aria-hidden="true" />
                      <Trans>Created</Trans>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {error ? (
            <p
              role="alert"
              data-testid="create-bot-error"
              className="text-body-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="min-w-0 space-y-3">
            <Field>
              <FieldLabel htmlFor="create-bot-style-select">
                <Trans>Style</Trans>
              </FieldLabel>
              <OptionSelect
                id="create-bot-style-select"
                data-testid="create-bot-style-select"
                aria-label={t`Style`}
                value={avatarSet}
                options={styleOptions}
                showSelectedIcon
                disabled={submitting}
                onValueChange={(next) => setPickedSet(next)}
              />
            </Field>

            <Field>
              <FieldLabel>
                {quantity > 1 ? <Trans>Primary color</Trans> : <Trans>Color</Trans>}
              </FieldLabel>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {BOT_COLORS.map((color) => {
                  const selected = primaryRow.look.color.toLowerCase() === color.toLowerCase();
                  return (
                    <button
                      key={color}
                      type="button"
                      disabled={submitting}
                      onClick={() => handlePrimaryColorChange(color)}
                      aria-label={t`Color ${color}`}
                      aria-pressed={selected}
                      className={cn(
                        "size-6 rounded-full border transition-[transform,opacity] hover:opacity-80 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                        selected
                          ? "scale-105 border-transparent ring-2 ring-foreground ring-offset-2 ring-offset-popover"
                          : "border-border",
                      )}
                      style={{ backgroundColor: color }}
                    />
                  );
                })}
              </div>
            </Field>
          </div>

          <div className="min-w-0 space-y-3 border-t border-border/60 pt-3">
            {hasQueryClient ? (
              <CreateBotModelFields disabled={submitting} onChange={setModelOverride} />
            ) : null}

            <div className="space-y-1">
              <label
                htmlFor="create-bot-own-computer"
                className="flex min-h-9 cursor-pointer items-center justify-between gap-3 text-body text-foreground"
              >
                <span>
                  <Trans>Own computer</Trans>
                </span>
                <Switch
                  id="create-bot-own-computer"
                  data-testid="create-bot-own-computer"
                  checked={ownComputer}
                  disabled={submitting}
                  onCheckedChange={handleOwnComputerChange}
                />
              </label>
              {vpnAutoOwnComputer ? (
                <p className="text-caption text-muted-foreground">
                  <Trans>Turned on automatically so each bot gets its own VPN.</Trans>
                </p>
              ) : null}
            </div>

            {vpn ? (
              <CreateBotVpnField vpn={vpn} value={vpnChoice} onChange={handleVpnChange} />
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {quantity > 1 && pendingRows.length > 1 ? (
                <Trans>Create {pendingRows.length}</Trans>
              ) : (
                <Trans>Create</Trans>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CreateBotModelFields({
  disabled,
  onChange,
}: {
  disabled: boolean;
  onChange: (override: ModelOverride) => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const credentialsQuery = useQuery(queries.models.credentials.queryOptions());
  const catalogQuery = useQuery(queries.models.list.queryOptions());
  const meQuery = useQuery(queries.me.queryOptions());
  const [modelKey, setModelKey] = useState("");
  const [thinkingLevel, setThinkingLevel] = useState("");

  const credentials = credentialsQuery.data ?? [];
  const rawCatalog = catalogQuery.data ?? [];
  const catalog = useMemo(() => rawCatalog.map(localizeModelEntry), [rawCatalog]);
  const me = meQuery.data ?? null;

  const {
    shownKey,
    choices,
    thinkingLevels,
    defaultThinkingLevel,
    savedModelKey,
    savedThinkingLevel,
  } = botModelState({ credentials, catalog, me, modelKey });

  if (choices.length === 0) return null;

  function emit(nextModelKey: string, nextThinking: string) {
    const nextState = botModelState({ credentials, catalog, me, modelKey: nextModelKey });
    const picked = nextModelKey ? nextState.selectedModel : null;
    onChange({
      ...(picked
        ? {
            modelProvider: picked.provider,
            modelId: picked.modelId,
            modelCredentialId: picked.credentialId,
          }
        : {}),
      ...(nextThinking ? { thinkingLevel: nextThinking as ThinkingLevel } : {}),
    });
  }

  return (
    <div className="min-w-0 space-y-3">
      <div className="min-w-0 rounded-lg border border-input px-3">
        <ChatModelPicker
          id="create-bot-model"
          choices={choices}
          value={shownKey}
          disabled={disabled}
          onChange={(key) => {
            const nextKey = savedModelKey(key);
            setModelKey(nextKey);
            setThinkingLevel("");
            emit(nextKey, "");
          }}
        />
      </div>
      {thinkingLevels.length > 0 ? (
        <Field>
          <FieldLabel htmlFor="create-bot-effort">
            <Trans>Effort</Trans>
          </FieldLabel>
          <OptionSelect
            id="create-bot-effort"
            data-testid="create-bot-effort-select"
            aria-label={t`Effort`}
            disabled={disabled}
            value={(thinkingLevel || defaultThinkingLevel) as ThinkingLevel}
            options={thinkingLevels.map((level) => ({
              value: level,
              label: thinkingLevelLabel(level),
            }))}
            onValueChange={(level) => {
              const nextThinking = savedThinkingLevel(level as ThinkingLevel) ?? "";
              setThinkingLevel(nextThinking);
              emit(modelKey, nextThinking);
            }}
          />
        </Field>
      ) : null}
    </div>
  );
}
