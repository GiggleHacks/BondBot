import type Docker from "dockerode";
import { runContainerCommand } from "./exec.js";

export interface VpnGeoProfile {
  countryCode: string;
  timezone: string;
  language: string;
  acceptLanguage: string;
}

export const GEO_PROFILE_CONTAINER_PATH = "/tmp/rakazo/geo-profile.json";

const COUNTRY_GEO_TABLE: Readonly<Record<string, Omit<VpnGeoProfile, "countryCode">>> = {
  AE: { timezone: "Asia/Dubai", language: "en-AE", acceptLanguage: "en-AE,en;q=0.9,ar;q=0.8" },
  AR: {
    timezone: "America/Argentina/Buenos_Aires",
    language: "es-AR",
    acceptLanguage: "es-AR,es;q=0.9,en-US;q=0.8",
  },
  AT: {
    timezone: "Europe/Vienna",
    language: "de-AT",
    acceptLanguage: "de-AT,de;q=0.9,en-US;q=0.8",
  },
  AU: { timezone: "Australia/Sydney", language: "en-AU", acceptLanguage: "en-AU,en;q=0.9" },
  BE: {
    timezone: "Europe/Brussels",
    language: "nl-BE",
    acceptLanguage: "nl-BE,nl;q=0.9,fr-BE;q=0.8,en-US;q=0.7",
  },
  BG: { timezone: "Europe/Sofia", language: "bg-BG", acceptLanguage: "bg-BG,bg;q=0.9,en-US;q=0.8" },
  BR: {
    timezone: "America/Sao_Paulo",
    language: "pt-BR",
    acceptLanguage: "pt-BR,pt;q=0.9,en-US;q=0.8",
  },
  CA: {
    timezone: "America/Toronto",
    language: "en-CA",
    acceptLanguage: "en-CA,en;q=0.9,fr-CA;q=0.8",
  },
  CH: {
    timezone: "Europe/Zurich",
    language: "de-CH",
    acceptLanguage: "de-CH,de;q=0.9,fr-CH;q=0.8,en-US;q=0.7",
  },
  CL: {
    timezone: "America/Santiago",
    language: "es-CL",
    acceptLanguage: "es-CL,es;q=0.9,en-US;q=0.8",
  },
  CO: {
    timezone: "America/Bogota",
    language: "es-CO",
    acceptLanguage: "es-CO,es;q=0.9,en-US;q=0.8",
  },
  CZ: {
    timezone: "Europe/Prague",
    language: "cs-CZ",
    acceptLanguage: "cs-CZ,cs;q=0.9,en-US;q=0.8",
  },
  DE: {
    timezone: "Europe/Berlin",
    language: "de-DE",
    acceptLanguage: "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7",
  },
  DK: {
    timezone: "Europe/Copenhagen",
    language: "da-DK",
    acceptLanguage: "da-DK,da;q=0.9,en-US;q=0.8",
  },
  EE: {
    timezone: "Europe/Tallinn",
    language: "et-EE",
    acceptLanguage: "et-EE,et;q=0.9,en-US;q=0.8",
  },
  ES: {
    timezone: "Europe/Madrid",
    language: "es-ES",
    acceptLanguage: "es-ES,es;q=0.9,en-US;q=0.8",
  },
  FI: {
    timezone: "Europe/Helsinki",
    language: "fi-FI",
    acceptLanguage: "fi-FI,fi;q=0.9,en-US;q=0.8",
  },
  FR: { timezone: "Europe/Paris", language: "fr-FR", acceptLanguage: "fr-FR,fr;q=0.9,en-US;q=0.8" },
  GB: { timezone: "Europe/London", language: "en-GB", acceptLanguage: "en-GB,en;q=0.9" },
  GR: {
    timezone: "Europe/Athens",
    language: "el-GR",
    acceptLanguage: "el-GR,el;q=0.9,en-US;q=0.8",
  },
  HK: {
    timezone: "Asia/Hong_Kong",
    language: "zh-HK",
    acceptLanguage: "zh-HK,zh;q=0.9,en-HK;q=0.8,en;q=0.7",
  },
  HU: {
    timezone: "Europe/Budapest",
    language: "hu-HU",
    acceptLanguage: "hu-HU,hu;q=0.9,en-US;q=0.8",
  },
  ID: { timezone: "Asia/Jakarta", language: "id-ID", acceptLanguage: "id-ID,id;q=0.9,en-US;q=0.8" },
  IE: { timezone: "Europe/Dublin", language: "en-IE", acceptLanguage: "en-IE,en;q=0.9" },
  IL: {
    timezone: "Asia/Jerusalem",
    language: "he-IL",
    acceptLanguage: "he-IL,he;q=0.9,en-US;q=0.8",
  },
  IN: { timezone: "Asia/Kolkata", language: "en-IN", acceptLanguage: "en-IN,en;q=0.9,hi;q=0.8" },
  IS: {
    timezone: "Atlantic/Reykjavik",
    language: "is-IS",
    acceptLanguage: "is-IS,is;q=0.9,en-US;q=0.8",
  },
  IT: { timezone: "Europe/Rome", language: "it-IT", acceptLanguage: "it-IT,it;q=0.9,en-US;q=0.8" },
  JP: { timezone: "Asia/Tokyo", language: "ja-JP", acceptLanguage: "ja-JP,ja;q=0.9,en-US;q=0.8" },
  KR: { timezone: "Asia/Seoul", language: "ko-KR", acceptLanguage: "ko-KR,ko;q=0.9,en-US;q=0.8" },
  LT: {
    timezone: "Europe/Vilnius",
    language: "lt-LT",
    acceptLanguage: "lt-LT,lt;q=0.9,en-US;q=0.8",
  },
  LU: {
    timezone: "Europe/Luxembourg",
    language: "fr-LU",
    acceptLanguage: "fr-LU,fr;q=0.9,de-LU;q=0.8,en-US;q=0.7",
  },
  LV: { timezone: "Europe/Riga", language: "lv-LV", acceptLanguage: "lv-LV,lv;q=0.9,en-US;q=0.8" },
  MX: {
    timezone: "America/Mexico_City",
    language: "es-MX",
    acceptLanguage: "es-MX,es;q=0.9,en-US;q=0.8",
  },
  MY: {
    timezone: "Asia/Kuala_Lumpur",
    language: "ms-MY",
    acceptLanguage: "ms-MY,ms;q=0.9,en-MY;q=0.8,en;q=0.7",
  },
  NL: {
    timezone: "Europe/Amsterdam",
    language: "nl-NL",
    acceptLanguage: "nl-NL,nl;q=0.9,en-US;q=0.8",
  },
  NO: { timezone: "Europe/Oslo", language: "nb-NO", acceptLanguage: "nb-NO,nb;q=0.9,en-US;q=0.8" },
  NZ: { timezone: "Pacific/Auckland", language: "en-NZ", acceptLanguage: "en-NZ,en;q=0.9" },
  PH: { timezone: "Asia/Manila", language: "en-PH", acceptLanguage: "en-PH,en;q=0.9" },
  PL: {
    timezone: "Europe/Warsaw",
    language: "pl-PL",
    acceptLanguage: "pl-PL,pl;q=0.9,en-US;q=0.8",
  },
  PT: {
    timezone: "Europe/Lisbon",
    language: "pt-PT",
    acceptLanguage: "pt-PT,pt;q=0.9,en-US;q=0.8",
  },
  RO: {
    timezone: "Europe/Bucharest",
    language: "ro-RO",
    acceptLanguage: "ro-RO,ro;q=0.9,en-US;q=0.8",
  },
  SE: {
    timezone: "Europe/Stockholm",
    language: "sv-SE",
    acceptLanguage: "sv-SE,sv;q=0.9,en-US;q=0.8",
  },
  SG: {
    timezone: "Asia/Singapore",
    language: "en-SG",
    acceptLanguage: "en-SG,en;q=0.9,zh-SG;q=0.8",
  },
  TH: { timezone: "Asia/Bangkok", language: "th-TH", acceptLanguage: "th-TH,th;q=0.9,en-US;q=0.8" },
  TR: {
    timezone: "Europe/Istanbul",
    language: "tr-TR",
    acceptLanguage: "tr-TR,tr;q=0.9,en-US;q=0.8",
  },
  TW: { timezone: "Asia/Taipei", language: "zh-TW", acceptLanguage: "zh-TW,zh;q=0.9,en-US;q=0.8" },
  UA: { timezone: "Europe/Kyiv", language: "uk-UA", acceptLanguage: "uk-UA,uk;q=0.9,en-US;q=0.8" },
  UK: { timezone: "Europe/London", language: "en-GB", acceptLanguage: "en-GB,en;q=0.9" },
  US: { timezone: "America/New_York", language: "en-US", acceptLanguage: "en-US,en;q=0.9" },
  VN: {
    timezone: "Asia/Ho_Chi_Minh",
    language: "vi-VN",
    acceptLanguage: "vi-VN,vi;q=0.9,en-US;q=0.8",
  },
  ZA: { timezone: "Africa/Johannesburg", language: "en-ZA", acceptLanguage: "en-ZA,en;q=0.9" },
};

/** Resolve consistent timezone and Accept-Language metadata for a VPN exit country code. */
export function geoProfileForCountry(countryCode: string | null | undefined): VpnGeoProfile | null {
  if (!countryCode) return null;
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === "UN") return null;
  const entry = COUNTRY_GEO_TABLE[code];
  if (!entry) return null;
  return {
    countryCode: code === "UK" ? "GB" : code,
    ...entry,
  };
}

/**
 * Push or clear `/tmp/rakazo/geo-profile.json` inside a running bot container so
 * `rakazo-browser` and `rakazo-page-browser` (CDP) match the active VPN exit country
 * immediately without recreating the container.
 */
export async function syncContainerGeoProfile(
  container: Docker.Container,
  countryCode: string | null | undefined,
): Promise<VpnGeoProfile | null> {
  const geo = geoProfileForCountry(countryCode);
  if (!geo) {
    await runContainerCommand(container, ["rm", "-f", GEO_PROFILE_CONTAINER_PATH], {
      timeoutMs: 4_000,
    });
    return null;
  }
  const payload = JSON.stringify({ ...geo, updatedAt: Date.now() });
  await runContainerCommand(
    container,
    [
      "sh",
      "-c",
      'mkdir -p /tmp/rakazo && printf %s "$1" > /tmp/rakazo/geo-profile.json.tmp && mv -f /tmp/rakazo/geo-profile.json.tmp /tmp/rakazo/geo-profile.json',
      "--",
      payload,
    ],
    { timeoutMs: 4_000 },
  );
  return geo;
}
