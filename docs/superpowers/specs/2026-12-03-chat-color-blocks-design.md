# Chat colour blocks

Status: approved and built.

## Intent

Tell at a glance what is happening in a chat. The current Chat colors choices are mostly one hue
each, and a finished tool run folds into a grey line, so different things look alike.

## Goals

- Each kind of thing in a chat has its own clearly different hue.
- Tinted blocks: a coloured left edge and a soft fill.
- A folded tool run still shows which kinds of tools it used.

## Non-goals

- Colouring or animating message bubbles. Bot bubbles keep their bot tint, yours keep theirs.
- Glow or pulse effects.
- Mobile. This is web and desktop, where Chat colors already works.

## Anti-goals

- Two kinds that look alike side by side.
- Unreadable text on light themes or on the tinted themes.

## Approaches

1. **A new Chat colors choice (chosen here).** Off and the five existing palettes keep working.
2. **Blocks always on, for every palette.** Changes looks that people already picked, and single-hue
   palettes would still look alike.
3. **Recolour the five existing palettes.** Loses the calm looks and still gives no blocks.

The user picked tinted blocks over a louder look with coloured, glowing bubbles. Where it lives
(approach 1) is a proposal.

## Design

A new choice, **Spectrum**, in Settings > General > Chat colors.

| Kind                                              | Hue     | Dark value          |
| ------------------------------------------------- | ------- | ------------------- |
| Thinking                                          | violet  | `#a78bfa`           |
| Terminal                                          | green   | `#4ade80`           |
| Web                                               | cyan    | `#22d3ee`           |
| Computer (tool steps and the computer card)       | blue    | `#60a5fa`           |
| Files (tool steps and file cards)                 | amber   | `#fbbf24`           |
| Memory                                            | magenta | `#e879f9`           |
| Other tools                                       | slate   | `#94a3b8`           |
| Needs you (questions, approvals, secrets, drafts) | pink    | `#f472b6`           |
| Helpers and bot-to-bot messages                   | orange  | `#fb923c`           |
| Routine events                                    | teal    | `#2dd4bf`           |
| Failed                                            | red     | theme `destructive` |

- Block: 3px left edge in the hue, fill at about 10% of the hue, square left corners.
- Tool steps: each step row is its own slim block.
- Folded tool run: one dot per kind used after the "Done" line, red if any step failed. Each dot has
  an accessible name.
- Replies (headings, bold, code, links) get their colours from the same set.
- Light themes darken the same hues, as the existing palettes do.
- Spectrum is not switched on automatically. It is picked in Settings.

## Constraints

- Other work in progress is editing `apps/web/src/styles/chat-style.css`. Put the new rules in their
  own stylesheet and keep edits to shared files to a few lines.
- `public/theme.js` paints the palette before first load, so it must accept the new value.
- Follow `AGENTS.md` and `DESIGN.md`. DESIGN.md calls the app monochrome; this stays opt-in.

## Left to the builder

Exact padding, how cards expose a styling hook, and how the Settings preview shows several kinds.
