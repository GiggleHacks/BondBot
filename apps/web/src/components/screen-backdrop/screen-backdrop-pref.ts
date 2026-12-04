// Local addition (BondBot): the animated backdrop in the bars around a scaled computer screen.
import { createStoredPreference } from "../../lib/preferences/stored-preference";

/** Whether screens show the backdrop on this device. Off by default for fresh users. */
export const screenBackdropPreference = createStoredPreference<boolean>({
  key: "rakazo.screenBackdrop",
  parse: (raw) => raw === "on",
  serialize: (on) => (on ? "on" : "off"),
});
