import type { PixelBotAvatarSet } from "@rakazo/contracts";
import { glyph, lattice, monolith, sentinel } from "./pixel-aliens.js";
import type { PixelAvatarDesign } from "./pixel-avatar.js";
import { cortex, daemon, glitch, oracle, orrery, prism } from "./pixel-constructs.js";
import { echo, sheet, wisp, wraith } from "./pixel-ghosts.js";
import { hex, mandible, reaper, warden } from "./pixel-robots.js";

/** Every pixel design by set. Web loads this module only once a bot wears one. */
export const PIXEL_AVATAR_DESIGNS: Readonly<Record<PixelBotAvatarSet, PixelAvatarDesign>> = {
  monolith,
  glyph,
  sentinel,
  lattice,
  warden,
  reaper,
  hex,
  mandible,
  sheet,
  wisp,
  wraith,
  echo,
  prism,
  oracle,
  cortex,
  orrery,
  glitch,
  daemon,
};
