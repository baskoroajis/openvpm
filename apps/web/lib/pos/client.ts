import type { ZodType } from "zod";
import { getPosConfig, posApiKey } from "./config";
import {
  posCatalogResponseSchema,
  posStaffResponseSchema,
  posHandoffCreatedSchema,
  posHandoffViewsSchema,
  type PosHandoffCreated,
  type PosHandoffView,
  type PosCatalogItem,
  type PosStaff,
} from "./types";

export const POS_REQUEST_TIMEOUT_MS = 10_000;
const MAX_CATALOG_PAGES = 20;

export class PosApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "PosApiError";
  }
}

type FetchLike = typeof fetch;

/** Typed client for the Vetline iPos integration API. iPos never calls us. */
export class PosClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  static fromEnv(): PosClient {
    const { baseUrl } = getPosConfig();
    if (!baseUrl) throw new PosApiError("IPOS_BASE_URL is not set.");
    return new PosClient(baseUrl, posApiKey());
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    schema: ZodType<T>,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.baseUrl + path, {
        method,
        headers: {
          "x-api-key": this.apiKey,
          ...extraHeaders,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(POS_REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new PosApiError(`Could not reach iPos: ${reason}`);
    }
    if (response.status === 401) {
      throw new PosApiError("iPos rejected the API key.", 401);
    }
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        json && typeof json === "object" && "error" in json
          ? String((json as { error: unknown }).error)
          : `iPos returned HTTP ${response.status}.`;
      throw new PosApiError(message, response.status);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new PosApiError(
        "iPos returned data in an unexpected format: " +
          parsed.error.issues[0]?.message,
        response.status,
      );
    }
    return parsed.data;
  }

  /** Every exposed catalog item (follows paging). */
  async getCatalog(): Promise<PosCatalogItem[]> {
    const items: PosCatalogItem[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < MAX_CATALOG_PAGES; page++) {
      const query = new URLSearchParams({ limit: "500" });
      if (cursor) query.set("cursor", cursor);
      const result = await this.request(
        "GET",
        `/integration/v1/catalog?${query}`,
        posCatalogResponseSchema,
      );
      items.push(...result.data);
      cursor = result.next ?? null;
      if (!cursor) return items;
    }
    throw new PosApiError("iPos catalog has too many pages.");
  }

  async getStaff(): Promise<PosStaff[]> {
    return (
      await this.request(
        "GET",
        "/integration/v1/staff",
        posStaffResponseSchema,
      )
    ).data;
  }

  /** Create the held sale. The key makes repeats safe (same key → same result). */
  async createHandoff(
    payload: unknown,
    idempotencyKey: string,
  ): Promise<PosHandoffCreated> {
    return this.request(
      "POST",
      "/integration/v1/handoffs",
      posHandoffCreatedSchema,
      payload,
      { "idempotency-key": idempotencyKey },
    );
  }

  /** Current state of hand-offs, by the reference we sent (max 100 per call). */
  async getHandoffs(refs: string[]): Promise<PosHandoffView[]> {
    const out: PosHandoffView[] = [];
    for (let i = 0; i < refs.length; i += 100) {
      const ids = refs.slice(i, i + 100).map(encodeURIComponent).join(",");
      out.push(
        ...(
          await this.request(
            "GET",
            `/integration/v1/handoffs?ids=${ids}`,
            posHandoffViewsSchema,
          )
        ).data,
      );
    }
    return out;
  }
}
