/** Address field wording by country (the stored columns stay `state` and `zip`). */
export function addressLabels(country?: string | null): {
  state: string;
  zip: string;
} {
  return (country ?? "US").toUpperCase() === "ID"
    ? { state: "Province", zip: "Postal code" }
    : { state: "State", zip: "Zip" };
}
