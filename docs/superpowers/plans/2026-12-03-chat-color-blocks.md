# Spectrum chat colour blocks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A "Spectrum" Chat colors choice that gives each kind of chat activity its own tinted block.

**Architecture:** Spectrum is one more palette. Its hues fill the existing `--ccs-*` variables, so
text colouring works unchanged. Cards declare what they are with `data-chat-block`, and a new
stylesheet draws the blocks only under `[data-chat-colors="spectrum"]`.

**Tech Stack:** React, plain CSS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-chat-color-blocks-design.md`

## Global Constraints

- Paths below are under `apps/web/`.
- Block: 3px start edge in the hue, fill about 10% of the hue, square corners.
- Hues: think `#a78bfa`, shell `#4ade80`, web `#22d3ee`, computer `#60a5fa`, files `#fbbf24`,
  memory `#e879f9`, other `#94a3b8`, needs `#f472b6`, helper `#fb923c`, routine `#2dd4bf`,
  failed theme `destructive`.
- Other palettes and Off look exactly as before.
- No commits, and only small edits to files other sessions have uncommitted changes in
  (`public/theme.js`, `appearance-pickers.tsx`). New rules go in a new stylesheet.

## Review Focus

- Reload with Spectrum saved: it paints from the first frame (Task 1 test).
- A question already answered or expired: no longer pink (Task 2 test).
- A failed step or helper: red, not its kind's hue (Task 2 test).
- A light theme: hues darken enough to read (Task 3 visual check).
- A run with many steps of one kind: one dot, not many (Task 2 test).

---

### Task 1: The Spectrum choice

**Files:** Modify `src/lib/preferences/chat-style-prefs.ts`, `public/theme.js`,
`src/pages/settings/appearance-pickers.tsx`. Test `src/lib/preferences/chat-spectrum.test.ts`.

**Interfaces:** Produces palette id `"spectrum"`, second in `CHAT_PALETTES` (after `off`), label `Spectrum`.

- [ ] Test: `parseChatPalette("spectrum") === "spectrum"`; running `public/theme.js` with
      `bondbot.chatColors=spectrum` sets `data-chat-colors="spectrum"`.
- [ ] Run it, see it fail.
- [ ] Add the id in the three places. Run it, see it pass.

### Task 2: Cards say what they are, folded runs show dots

**Files:** Create `src/components/messages/ToolKindDots.tsx`, test
`src/components/messages/chat-blocks.test.tsx`. Modify `ToolActivityDisclosure.tsx`,
`SubagentCard.tsx`, `AskCard.tsx`, `SecretAskCard.tsx`, `ToolQuestionCard.tsx`,
`OutgoingDraftCard.tsx`, `ArtifactFileCard.tsx`, `src/components/computers/ComputerCard.tsx`,
`src/pages/shell/chat/message-cards.tsx`, `routine-event-row.tsx`, `message-view.tsx`.

**Interfaces:**
- Produces `data-chat-block="needs|helper|computer|files|routine|failed"` on card roots.
  `needs` is present only while the card still waits on the person.
- Produces `ToolKindDots({ steps })`, rendering `<span data-tool-dots>` with one
  `<span data-tool-dot={kind | "failed"} role="img" aria-label>` per distinct kind, only when the
  saved palette is `spectrum`.
- `ToolActivityDisclosure` gains optional `steps`, and draws the dots when not live.

- [ ] Tests: three shell steps and one web step give dots `["shell","web"]`; a failed step adds
      `failed`; palette `steel` gives no dots; a running helper card has `data-chat-block="helper"`
      and a failed one `"failed"`; a pending tool question has `"needs"` and a settled one has none.
- [ ] Run, see them fail.
- [ ] Implement. Run these and the existing message and card tests, see them pass.

### Task 3: The blocks

**Files:** Create `src/styles/chat-spectrum.css`. Modify `src/styles.css` (one `@import` after
`chat-style.css`), `src/pages/settings/ChatStylePreview.tsx` (two sample tool rows).

**Interfaces:** Consumes Task 1's id and Task 2's attributes.

- [ ] Palette variables, light-theme darkening for the three new hues, block rules for thinking,
      tool rows (rail hidden), `data-chat-block`, dots, and a striped settings swatch.
- [ ] `pnpm check` passes; Biome passes on changed files.
- [ ] Look at it in a browser, dark and light, then remove any temporary harness.
