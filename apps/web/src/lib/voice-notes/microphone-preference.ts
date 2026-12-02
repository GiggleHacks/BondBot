import { createStoredPreference } from "../preferences/stored-preference";

/** The microphone chosen in Settings for voice notes; empty means automatic. */
export const microphonePreference = createStoredPreference<string>({
  key: "bondbot.microphone",
  parse: (raw) => raw ?? "",
  serialize: (deviceId) => deviceId || null,
});
