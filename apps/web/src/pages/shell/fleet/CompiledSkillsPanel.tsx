import { Button, Input, Spinner, Textarea, toast } from "@rakazo/ui-web";
import { Play, Plus, RefreshCw, Sparkles, Wrench, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSave } from "../../../lib/query/query";
import type { CompiledSkill, CompiledSkillRunResult } from "./fleet-api";
import { createCompiledSkill, fetchCompiledSkills, runCompiledSkill } from "./fleet-api";

/**
 * UI for Compiled Zero-Token Self-Healing Skills inside a bot's Computer panel.
 * Lists saved Playwright/CDP fast skills, compiles new ones, and runs them in 1 click
 * showing zero-token execution duration vs. self-healing fallback status.
 */
export function CompiledSkillsPanel({ botId, botName }: { botId: string; botName: string }) {
  const [skills, setSkills] = useState<CompiledSkill[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<Record<string, CompiledSkillRunResult>>({});

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [script, setScript] = useState("");
  const [fallbackPrompt, setFallbackPrompt] = useState("");

  const activeBotIdRef = useRef(botId);
  activeBotIdRef.current = botId;
  const loadControllerRef = useRef<AbortController | null>(null);

  const loadSkills = useCallback(async () => {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;
    setLoading(true);
    try {
      const list = await fetchCompiledSkills(botId, controller.signal);
      if (!controller.signal.aborted && activeBotIdRef.current === botId) {
        setSkills(list);
      }
    } catch {
      // Leave existing list intact if offline.
    } finally {
      if (!controller.signal.aborted && activeBotIdRef.current === botId) {
        setLoading(false);
      }
    }
  }, [botId]);

  useEffect(() => {
    setLastResults({});
    setCreating(false);
    setRunningId(null);
    void loadSkills();
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [botId, loadSkills]);

  const compileSkill = useSave({
    save: async (input: {
      botId: string;
      name: string;
      description: string;
      script: string;
      fallbackPrompt?: string;
    }) => createCompiledSkill(input),
    onSaved: (created) => {
      setSkills((prev) => [created, ...prev]);
      setName("");
      setDescription("");
      setScript("");
      setFallbackPrompt("");
      setCreating(false);
      toast.success(`Compiled skill "${created.name}" saved for ${botName}.`);
    },
  });

  function handleSaveSkill() {
    if (!name.trim() || !script.trim() || compileSkill.pending) return;
    compileSkill.run({
      botId,
      name: name.trim(),
      description: description.trim(),
      script: script.trim(),
      fallbackPrompt: fallbackPrompt.trim() || undefined,
    });
  }

  async function handleRunSkill(skill: CompiledSkill) {
    if (runningId) return;
    const runBotId = botId;
    setRunningId(skill.id);
    try {
      const result = await runCompiledSkill(skill.id, runBotId);
      if (activeBotIdRef.current !== runBotId) return;
      setLastResults((prev) => ({ ...prev, [skill.id]: result }));
      setSkills((prev) =>
        prev.map((item) =>
          item.id === skill.id
            ? {
                ...item,
                lastRunMs: result.durationMs,
                lastRunStatus: result.status,
                runCount: item.runCount + 1,
                healedCount: item.healedCount + (result.status === "self_healed" ? 1 : 0),
              }
            : item,
        ),
      );
      if (result.status === "zero_token_ok") {
        toast.success(`Ran "${skill.name}" in ${result.durationMs}ms (0 tokens).`);
      } else if (result.status === "self_healed") {
        toast.success(`"${skill.name}" self-healed and completed in ${result.durationMs}ms.`);
      } else {
        toast.error(result.error || `Skill "${skill.name}" failed.`);
      }
    } finally {
      if (activeBotIdRef.current === runBotId) setRunningId(null);
    }
  }

  return (
    <div
      data-testid="compiled-skills-panel"
      className="mt-3 rounded-xl border border-border/80 bg-card/60 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Zap size={14} className="shrink-0 text-cyan-500" aria-hidden="true" />
          <span className="truncate text-label font-semibold text-foreground">
            Compiled Zero-Token Skills
          </span>
          {skills.length > 0 ? (
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-caption font-medium text-muted-foreground tabular-nums">
              {skills.length}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={loading}
            aria-label="Refresh compiled skills"
            onClick={() => void loadSkills()}
          >
            <RefreshCw
              size={12}
              className={loading ? "animate-spin" : undefined}
              aria-hidden="true"
            />
          </Button>
          <Button
            type="button"
            variant={creating ? "secondary" : "outline"}
            size="xs"
            data-testid="new-compiled-skill-btn"
            onClick={() => setCreating((open) => !open)}
          >
            <Plus size={12} aria-hidden="true" />
            <span>{creating ? "Cancel" : "Compile"}</span>
          </Button>
        </div>
      </div>

      {creating ? (
        <div className="mt-2.5 space-y-2 rounded-lg border border-border/70 bg-background/70 p-2.5">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Skill name (e.g. Export Daily Invoices)"
            aria-label="Compiled skill name"
          />
          <Input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Short description (optional)"
            aria-label="Compiled skill description"
          />
          <Textarea
            rows={4}
            value={script}
            onChange={(event) => setScript(event.target.value)}
            placeholder="Playwright / CDP steps (JS or JSON actions)..."
            aria-label="Playwright or CDP script"
            className="font-mono text-label"
          />
          <Input
            value={fallbackPrompt}
            onChange={(event) => setFallbackPrompt(event.target.value)}
            placeholder="Self-healing fallback instruction if a selector changes..."
            aria-label="Self-healing fallback instruction"
          />
          {compileSkill.error ? (
            <p role="alert" className="text-label text-rose-500">
              {compileSkill.error.message}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button
              type="button"
              size="xs"
              disabled={!name.trim() || !script.trim() || compileSkill.pending}
              data-testid="save-compiled-skill-btn"
              onClick={handleSaveSkill}
            >
              <Sparkles size={12} aria-hidden="true" />
              <span>{compileSkill.pending ? "Compiling..." : "Save Fast Skill"}</span>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-2 space-y-1.5">
        {loading && skills.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-3 text-label text-muted-foreground">
            <Spinner aria-label="Loading compiled skills" />
            <span>Loading compiled skills...</span>
          </div>
        ) : skills.length === 0 ? (
          <p className="py-2 text-label text-muted-foreground">
            No compiled Playwright/CDP skills yet. Compile a repeatable browser flow to run it in
            milliseconds with zero LLM tokens.
          </p>
        ) : (
          skills.map((skill) => {
            const running = runningId === skill.id;
            const latest = lastResults[skill.id];
            const status = latest?.status ?? skill.lastRunStatus;
            const duration = latest?.durationMs ?? skill.lastRunMs;
            return (
              <div
                key={skill.id}
                data-testid={`compiled-skill-${skill.id}`}
                className="rounded-lg border border-border/70 bg-background/60 px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-label font-medium text-foreground">
                      {skill.name}
                    </div>
                    {skill.description ? (
                      <div className="truncate text-caption text-muted-foreground">
                        {skill.description}
                      </div>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    disabled={Boolean(runningId)}
                    data-testid={`run-compiled-skill-${skill.id}`}
                    onClick={() => void handleRunSkill(skill)}
                  >
                    {running ? (
                      <Spinner aria-label="Running skill" />
                    ) : (
                      <Play size={11} className="fill-current" aria-hidden="true" />
                    )}
                    <span>{running ? "Running" : "Run"}</span>
                  </Button>
                </div>

                {status || duration != null ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-caption">
                    {status === "zero_token_ok" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-500">
                        <Zap size={10} aria-hidden="true" />
                        <span>Zero-Token OK</span>
                        {duration != null ? (
                          <span className="tabular-nums opacity-85">{duration}ms</span>
                        ) : null}
                      </span>
                    ) : status === "self_healed" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-500">
                        <Wrench size={10} aria-hidden="true" />
                        <span>Self-Healed Fallback</span>
                        {duration != null ? (
                          <span className="tabular-nums opacity-85">{duration}ms</span>
                        ) : null}
                      </span>
                    ) : status === "failed" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2 py-0.5 font-medium text-rose-500">
                        <span>Failed</span>
                        {duration != null ? (
                          <span className="tabular-nums opacity-85">{duration}ms</span>
                        ) : null}
                      </span>
                    ) : null}
                    {latest?.healedReason ? (
                      <span className="truncate text-muted-foreground">{latest.healedReason}</span>
                    ) : latest?.error ? (
                      <span className="truncate text-rose-500">{latest.error}</span>
                    ) : latest?.output ? (
                      <span className="truncate text-muted-foreground">{latest.output}</span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
