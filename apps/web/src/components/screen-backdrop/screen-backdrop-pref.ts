// Local addition (BondBot): the animated backdrop in the bars around a scaled computer screen.
import { createStoredPreference } from "../../lib/preferences/stored-preference";

/** Whether screens show the backdrop on this device. On by default unless turned off. */
export const screenBackdropPreference = createStoredPreference<boolean>({
  key: "rakazo.screenBackdrop",
  parse: (raw) => raw !== "off",
  serialize: (on) => (on ? "on" : "off"),
});
