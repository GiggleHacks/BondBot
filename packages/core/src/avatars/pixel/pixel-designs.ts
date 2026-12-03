import type { PixelBotAvatarSet } from "@rakazo/contracts";
import { glyph, lattice, monolith, sentinel } from "./pixel-aliens.js";
import type { PixelAvatarDesign } from "./pixel-avatar.js";
import { daemon, glitch } from "./pixel-daemons.js";
import { echo, sheet, wisp, wraith } from "./pixel-ghosts.js";

/** Every pixel design by set. Web loads this module only once a bot wears one. */
export const PIXEL_AVATAR_DESIGNS: Readonly<Record<PixelBotAvatarSet, PixelAvatarDesign>> = {
  monolith,
  glyph,
  sentinel,
  lattice,
  sheet,
  wisp,
  wraith,
  echo,
  glitch,
  daemon,
};
