import { describe, expect, it } from "vitest";
import { addressLabels } from "../address-labels";
import { isClinicRegionCode, CLINIC_TIMEZONES } from "../clinic-regions";
import { formatCurrency, localeForCountry, regionDefaults } from "../format";

describe("Indonesia region", () => {
  it("is a selectable clinic region with Indonesian time zones", () => {
    expect(isClinicRegionCode("ID")).toBe(true);
    expect(CLINIC_TIMEZONES).toContain("Asia/Jakarta");
  });
  it("defaults to rupiah, no added tax and WIB", () => {
    expect(regionDefaults("ID")).toEqual({
      currency: "idr",
      taxRatePercent: "0.00",
      timezone: "Asia/Jakarta",
    });
    expect(localeForCountry("id")).toBe("id-ID");
  });
  it("formats whole rupiah with dot grouping", () => {
    const text = formatCurrency("165000.00", "idr", "ID").replace(/\s/g, " ");
    expect(text).toMatch(/^Rp ?165\.000$/);
  });
  it("keeps visible fractions instead of rounding a balance", () => {
    expect(formatCurrency("1000.50", "idr", "ID")).toMatch(/1\.000,5/);
  });
  it("words the address fields for Indonesia, leaves other countries alone", () => {
    expect(addressLabels("ID")).toEqual({ state: "Province", zip: "Postal code" });
    expect(addressLabels("US")).toEqual({ state: "State", zip: "Zip" });
    expect(addressLabels(undefined)).toEqual({ state: "State", zip: "Zip" });
  });
});
