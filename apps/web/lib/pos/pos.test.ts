import { describe, expect, it, vi } from "vitest";
import { getPosConfig, isPosConfigured } from "./config";
import { PosApiError, PosClient } from "./client";
import { posItemFingerprint, toWanted } from "./catalog-sync";
import { handoffRef, hasVariance, retryDelayMinutes } from "./handoff";
import { posCatalogItemSchema, type PosCatalogItem } from "./types";

const item = (over: Partial<PosCatalogItem> = {}): PosCatalogItem =>
  posCatalogItemSchema.parse({
    id: "item-1",
    code: "KLN-001",
    name: "Inj Vitamin",
    category: "Klinik",
    price: 15000,
    isService: true,
    ...over,
  });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("pos config", () => {
  it("needs the switch, a URL and a key", () => {
    expect(isPosConfigured({})).toBe(false);
    expect(
      isPosConfigured({ POS_HANDOFF_ENABLED: "true", IPOS_BASE_URL: "http://x" }),
    ).toBe(false);
    expect(
      isPosConfigured({
        POS_HANDOFF_ENABLED: "TRUE",
        IPOS_BASE_URL: "http://x/",
        IPOS_API_KEY: "k",
      }),
    ).toBe(true);
  });
  it("trims trailing slashes from the URL", () => {
    expect(getPosConfig({ IPOS_BASE_URL: "http://x///" }).baseUrl).toBe("http://x");
  });
});

describe("catalog mapping", () => {
  it("gives items with the same name and price different fingerprints", () => {
    const a = posItemFingerprint(item({ id: "a" }));
    const b = posItemFingerprint(item({ id: "b" }));
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
  it("changes the fingerprint when the price changes", () => {
    expect(posItemFingerprint(item({ price: 1 }))).not.toBe(posItemFingerprint(item({ price: 2 })));
  });
  it("fits OpenVPM column limits and formats the price", () => {
    const w = toWanted(item({ code: "X".repeat(80), category: "C".repeat(180), price: 165000 }));
    expect(w.code).toHaveLength(32);
    expect(w.category).toHaveLength(128);
    expect(w.defaultPrice).toBe("165000.00");
    expect(w.taxable).toBe(false);
    expect(toWanted(item({ taxRate: 0.11 })).taxable).toBe(true);
  });
  it("treats blank code and category as null", () => {
    const w = toWanted(item({ code: "  ", category: null }));
    expect(w.code).toBeNull();
    expect(w.category).toBeNull();
  });
});

describe("PosClient", () => {
  it("sends the API key and follows catalog paging", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(String(url));
      expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("secret");
      return calls.length === 1
        ? json({ data: [item({ id: "a" })], next: "p2" })
        : json({ data: [item({ id: "b" })], next: null });
    });
    const client = new PosClient("http://ipos", "secret", fetchImpl as unknown as typeof fetch);
    const items = await client.getCatalog();
    expect(items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(calls[1]).toContain("cursor=p2");
  });

  it("reports a rejected key clearly", async () => {
    const client = new PosClient("http://ipos", "bad", (async () => json({ error: "no" }, 401)) as unknown as typeof fetch);
    await expect(client.getStaff()).rejects.toMatchObject({ name: "PosApiError", status: 401 });
  });

  it("surfaces iPos error messages", async () => {
    const client = new PosClient("http://ipos", "k", (async () => json({ error: "boom" }, 500)) as unknown as typeof fetch);
    await expect(client.getStaff()).rejects.toThrow("boom");
  });

  it("rejects data in an unexpected shape", async () => {
    const client = new PosClient("http://ipos", "k", (async () => json({ data: [{ nope: true }] })) as unknown as typeof fetch);
    await expect(client.getStaff()).rejects.toBeInstanceOf(PosApiError);
  });

  it("wraps network failures", async () => {
    const client = new PosClient("http://ipos", "k", (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch);
    await expect(client.getCatalog()).rejects.toThrow(/Could not reach iPos: ECONNREFUSED/);
  });
});

describe("hand-off rules", () => {
  it("uses the invoice id first, then a numbered reference after a re-send", () => {
    expect(handoffRef("abc", 1)).toBe("abc");
    expect(handoffRef("abc", 2)).toBe("abc#2");
  });
  it("backs off 1, 2, 4 … minutes and caps at an hour", () => {
    expect([1, 2, 3, 4].map(retryDelayMinutes)).toEqual([1, 2, 4, 8]);
    expect(retryDelayMinutes(10)).toBe(60);
  });
  it("flags a difference in the total but ignores float noise", () => {
    expect(hasVariance("72000.00", 82000)).toBe(true);
    expect(hasVariance("72000.00", 72000)).toBe(false);
    expect(hasVariance(0.1 + 0.2, "0.30")).toBe(false);
  });
  it("sends the idempotency key and reads hand-off states", async () => {
    const seen: Array<{ url: string; key: string | undefined }> = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), key: (init?.headers as Record<string, string>)["idempotency-key"] });
      return String(url).includes("?ids=")
        ? json({ data: [{ invoiceId: "a", state: "paid", saleNumber: "INV-1", total: 5 }] })
        : json({ handoffId: "h1", heldSaleNumber: "HLD-1", state: "held" }, 201);
    });
    const client = new PosClient("http://ipos", "k", fetchImpl as unknown as typeof fetch);
    expect((await client.createHandoff({ invoiceId: "a" }, "a")).heldSaleNumber).toBe("HLD-1");
    expect(seen[0]!.key).toBe("a");
    expect((await client.getHandoffs(["a", "b#2"]))[0]!.state).toBe("paid");
    expect(seen[1]!.url).toContain("ids=a,b%232");
  });
});
