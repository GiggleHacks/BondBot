import { describe, expect, it } from "vitest";
import { geoProfileForCountry } from "./vpn-geo.js";

describe("geoProfileForCountry", () => {
  it("resolves consistent timezone and Accept-Language for known VPN countries", () => {
    expect(geoProfileForCountry("de")).toEqual({
      countryCode: "DE",
      timezone: "Europe/Berlin",
      language: "de-DE",
      acceptLanguage: "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7",
    });
    expect(geoProfileForCountry("JP")).toEqual({
      countryCode: "JP",
      timezone: "Asia/Tokyo",
      language: "ja-JP",
      acceptLanguage: "ja-JP,ja;q=0.9,en-US;q=0.8",
    });
    expect(geoProfileForCountry("uk")?.countryCode).toBe("GB");
  });

  it("returns null for unknown, unset, or invalid country codes", () => {
    expect(geoProfileForCountry(null)).toBeNull();
    expect(geoProfileForCountry(undefined)).toBeNull();
    expect(geoProfileForCountry("UN")).toBeNull();
    expect(geoProfileForCountry("ZZ")).toBeNull();
    expect(geoProfileForCountry("Germany")).toBeNull();
  });
});
