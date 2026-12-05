/**
 * Vetline iPos connection settings (SPEC §4.1). Read from the server
 * environment so the API key never reaches the browser or the database.
 *
 *   POS_HANDOFF_ENABLED=true
 *   IPOS_BASE_URL=http://localhost:4010      (internal URL of the iPos integration API)
 *   IPOS_API_KEY=...                         (X-API-Key for /integration/v1/*)
 */
type Env = Record<string, string | undefined>;

export type PosConfig = {
  enabled: boolean;
  baseUrl: string | null;
  hasApiKey: boolean;
};

function nonBlank(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function getPosConfig(env: Env = process.env): PosConfig {
  const baseUrl = nonBlank(env.IPOS_BASE_URL)?.replace(/\/+$/, "") ?? null;
  return {
    enabled: nonBlank(env.POS_HANDOFF_ENABLED)?.toLowerCase() === "true",
    baseUrl,
    hasApiKey: nonBlank(env.IPOS_API_KEY) !== null,
  };
}

/** Whether the integration is switched on AND fully configured. */
export function isPosConfigured(env: Env = process.env): boolean {
  const c = getPosConfig(env);
  return c.enabled && c.baseUrl !== null && c.hasApiKey;
}

export function posApiKey(env: Env = process.env): string {
  const key = nonBlank(env.IPOS_API_KEY);
  if (!key) throw new Error("IPOS_API_KEY is not set.");
  return key;
}
