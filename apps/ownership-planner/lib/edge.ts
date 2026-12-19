// lib/edge.ts
//
// The only place the planner's server layer talks to Supabase.
//
// The browser cannot talk to Supabase at all. anon and authenticated have zero
// table grants in the fni schema -- deliberately, because buyer PII lives in
// fni.sessions: address, phone, email and lienholder details that are kept out
// of the shared public.deals table on purpose. Every read and write goes through
// an Edge Function, and those functions authenticate with FNI_WEBHOOK_SECRET,
// which a static page cannot hold without publishing it to anyone who opens
// developer tools.
//
// So this server layer exists to hold the secret and forward calls. It contains
// no business logic: that lives in the Edge Functions, where it is already
// tested and where the service-role key lives.

import "server-only";
import { cookies } from "next/headers";
import { liveConsoleCookie } from "./admin-session-rules";

/** Where the staff sign-in travels to the Edge Functions (_shared/staff-auth.ts). */
const STAFF_HEADER = "x-staff-session";

/**
 * The staff sign-in cookie of the request being served, forwarded as it is.
 *
 * The Edge Functions check it themselves: its signature, and that the person's
 * profile covers the deal's tenant and store. So a page that forgets to check
 * the sign-in still cannot show a deal, and a deal link on its own opens
 * nothing. Read per call, never cached. Outside a request there is no cookie,
 * and the function refuses, which is the right answer.
 */
async function staffSession(): Promise<string | null> {
  try {
    const jar = await cookies();
    return liveConsoleCookie((name) => jar.get(name)?.value);
  } catch {
    return null;
  }
}

export class EdgeError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown
  ) {
    super(message);
    this.name = "EdgeError";
  }
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Refuse a session ID that is not a well-formed UUID, so malformed input never
 * reaches an Edge Function.
 */
export function isSessionId(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

function base(): string {
  const url = process.env.SUPABASE_URL;
  if (!url) throw new Error("SUPABASE_URL is not set");
  const fns = process.env.FNI_FUNCTIONS_BASE ?? "functions/v1";
  return `${url.replace(/\/+$/, "")}/${fns.replace(/^\/+|\/+$/g, "")}`;
}

/**
 * Where every Edge Function PS calls runs: Northern Virginia, next to the database
 * (Supabase project in us-east-1). Without it a function runs in the region
 * nearest the caller, and each of its many database reads crosses the
 * country. Sent as the x-region header (Supabase regional invocation).
 * The PS server itself runs there too (vercel.json, iad1).
 */
export const FUNCTION_REGION = "us-east-1";

function secret(): string {
  const s = process.env.FNI_WEBHOOK_SECRET;
  if (!s) throw new Error("FNI_WEBHOOK_SECRET is not set");
  return s;
}

/**
 * Call an Edge Function.
 *
 * The secret goes in a header, never the query string, so it does not end up in
 * access logs or browser history even though the functions accept both.
 */
async function call<T>(
  fn: string,
  init: {
    method: "GET" | "POST";
    query?: Record<string, string>;
    body?: unknown;
    /** Give up after this long. Only the automatic VIN decode sets one. */
    timeoutMs?: number;
    /**
     * Make the request even if an identical one already ran in this render.
     * Next memoizes identical GETs within a render, so a second read of the
     * same URL returns the first response without asking again. A request that
     * carries a signal is never memoized, so a fresh read gets its own.
     */
    fresh?: boolean;
  }
): Promise<T> {
  const url = new URL(`${base()}/${fn}`);
  for (const [k, v] of Object.entries(init.query ?? {})) {
    url.searchParams.set(k, v);
  }

  const staff = await staffSession();
  const res = await fetch(url, {
    method: init.method,
    headers: {
      "x-webhook-secret": secret(),
      "x-region": FUNCTION_REGION,
      ...(staff ? { [STAFF_HEADER]: staff } : {}),
      ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    // Session data changes as the customer works; never serve it from a cache.
    cache: "no-store",
    signal:
      init.timeoutMs !== undefined ? AbortSignal.timeout(init.timeoutMs)
      : init.fresh ? new AbortController().signal
      : undefined,
  });

  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }

  if (!res.ok) {
    const message =
      (parsed && typeof parsed === "object" && "error" in parsed
        ? String((parsed as { error: unknown }).error)
        : null) ?? `${fn} failed with ${res.status}`;
    throw new EdgeError(res.status, message, parsed);
  }

  return parsed as T;
}

export const edge = {
  sessionGet: <T>(sessionId: string) =>
    call<T>("fni-session-get", { method: "GET", query: { session_id: sessionId } }),

  sessionSave: <T>(body: unknown) =>
    call<T>("fni-session-save", { method: "POST", body }),

  acknowledgment: <T>(body: unknown) =>
    call<T>("fni-acknowledgment", { method: "POST", body }),

  rate: <T>(body: unknown) => call<T>("fni-rate-vehicle", { method: "POST", body }),

  submit: <T>(body: unknown) =>
    call<T>("fni-contract-submit", { method: "POST", body }),

  documents: <T>(body: unknown) =>
    call<T>("fni-contract-documents", { method: "POST", body }),

  // ── The internal console ────────────────────────────────────────────
  // Same seam, same secret, same reason: the browser cannot hold it. The
  // console's own sign-in decides who reaches this layer; the secret decides
  // that only this layer reaches Supabase.

  adminAuth: <T>(email: string, password: string) =>
    call<T>("fni-admin-auth", { method: "POST", body: { email, password } }),

  /**
   * The console's own sign-in form: the same check, and when admitted the
   * Supabase session comes back too, so it becomes the one DocuRide sign-in
   * every app shares (lib/shared-sign-in.ts). Only the console form uses this;
   * a manager approving on someone else's screen must not sign that screen in.
   */
  adminSignIn: <T>(email: string, password: string) =>
    call<T>("fni-admin-auth", { method: "POST", body: { email, password, share: true } }),

  /** The same check for the shared DocuRide sign-in (lib/shared-sign-in.ts): whose token it is, and whether they may use PS. */
  adminAuthToken: <T>(accessToken: string) =>
    call<T>("fni-admin-auth", { method: "POST", body: { access_token: accessToken } }),

  adminSessions: <T>(limit: number) =>
    call<T>("fni-admin-sessions", {
      method: "GET",
      query: { limit: String(limit) },
    }),

  /** The signed-in person's PS role and stores (migration 0058), for the admin menu. */
  adminMe: <T>() => call<T>("fni-admin-sessions", { method: "GET", query: { section: "me" } }),

  /** Administration > Staff: every sign-in, its role and stores. Administrators only. */
  adminStaff: <T>() => call<T>("fni-admin-sessions", { method: "GET", query: { section: "staff" } }),
  adminSaveStaff: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-sessions", { method: "POST", body: { section: "staff", ...body } }),

  // Staff re-rating a session by hand, after fixing whatever stopped it. The
  // planner only ever rates from "Pending", so this is the one way to ask again.
  adminRate: <T>(sessionId: string, ratedBy?: string) =>
    call<T>("fni-rate-vehicle", { method: "POST", body: ratedBy ? { session_id: sessionId, rated_by: ratedBy } : { session_id: sessionId } }),

  // ── The Verify step ─────────────────────────────────────────────────
  // Staff only. The sheet, the two fields nobody else carries, the CRM refresh,
  // and the gate itself.

  verifySheet: <T>(sessionId: string, opts: { fresh?: boolean } = {}) =>
    call<T>("fni-session-verify", {
      method: "GET",
      query: { session_id: sessionId },
      fresh: opts.fresh,
    }),

  /** The F&I check against DX1 (fni-dx1-check). Reads the CRM, never writes it. */
  dx1Check: <T>(sessionId: string) =>
    call<T>("fni-dx1-check", { method: "POST", body: { session_id: sessionId } }),

  verifyAction: <T>(body: Record<string, unknown>) =>
    call<T>("fni-session-verify", { method: "POST", body }),

  /** Ask TecAssured what a VIN is. Its own function, not a verify action: it is
   *  the only part of this screen that calls the provider, and keeping it here
   *  made the sheet endpoint bundle the whole TecAssured client. */
  vinDecode: <T>(sessionId: string, opts: { auto?: boolean; timeoutMs?: number } = {}) =>
    call<T>("fni-vin-decode", {
      method: "POST",
      body: opts.auto ? { session_id: sessionId, auto: true } : { session_id: sessionId },
      timeoutMs: opts.timeoutMs,
    }),

  /** Void a contract, or clear a session parked at Submit Status Unknown.
   *  Staff only, and both are recorded against whoever is signed in. */
  contractVoid: <T>(body: Record<string, unknown>) =>
    call<T>("fni-contract-void", { method: "POST", body }),

  adminSettings: <T>() => call<T>("fni-admin-settings", { method: "GET" }),

  adminSaveSettings: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body }),

  /** The Pricing section: one scope's rules, the preview and the gap check. */
  adminPricing: <T>(query: Record<string, string>) =>
    call<T>("fni-admin-settings", {
      method: "GET",
      query: { ...query, section: "pricing" },
    }),

  /** Save, delete or copy pricing rules. Checked and written by the function. */
  adminSavePricing: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body: { ...body, section: "pricing" } }),

  /** The Stores section: each store's time zone. */
  adminStores: <T>() =>
    call<T>("fni-admin-settings", { method: "GET", query: { section: "stores" } }),

  adminSaveStore: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body: { ...body, section: "stores" } }),

  /** The Brands section: brands, parent-company groupings, the provider's spellings. */
  adminBrands: <T>() =>
    call<T>("fni-admin-settings", { method: "GET", query: { section: "brands" } }),

  adminSaveBrands: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body: { ...body, section: "brands" } }),

  /** The Providers section: every provider, its stores and its sheets. */
  adminProviders: <T>() =>
    call<T>("fni-admin-settings", { method: "GET", query: { section: "providers" } }),

  adminSaveProviders: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body: { ...body, section: "providers" } }),

  /** Providers, Product wording: a provider's catalog products and their wording. */
  adminWording: <T>(providerId: string) =>
    call<T>("fni-admin-settings", { method: "GET", query: { section: "wording", provider_id: providerId } }),

  adminSaveWording: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body: { ...body, section: "wording" } }),

  /** The Menus section: every menu template with its slots. */
  /** `operatorId` says whether the signed-in person may change presets (managers only). */
  adminTemplates: <T>(operatorId?: string) =>
    call<T>("fni-admin-settings", {
      method: "GET",
      query: operatorId ? { section: "templates", operator_id: operatorId } : { section: "templates" },
    }),

  adminSaveTemplates: <T>(body: Record<string, unknown>) =>
    call<T>("fni-admin-settings", { method: "POST", body: { ...body, section: "templates" } }),

  /** Prepare menu (fni-menu-prepare): the deal's sheet, and saving it. */
  menuPrepare: <T>(sessionId: string) =>
    call<T>("fni-menu-prepare", { method: "GET", query: { session_id: sessionId } }),
  menuPrepareSave: <T>(body: Record<string, unknown>) =>
    call<T>("fni-menu-prepare", { method: "POST", body }),

  /** Price sheets: one provider's list, or one sheet with its rates. */
  priceSheets: <T>(query: Record<string, string>) =>
    call<T>("fni-price-sheets", { method: "GET", query }),

  /** Upload, correct, leave out, publish, retire. Checked by the function. */
  priceSheetWrite: <T>(body: Record<string, unknown>) =>
    call<T>("fni-price-sheets", { method: "POST", body }),

  /** Move the deal's held contract documents into its Deal Jacket. Never calls a provider. */
  documentsToDealJacket: <T>(body: Record<string, unknown>) =>
    call<T>("fni-documents-to-deal-jacket", { method: "POST", body }),

  /** OEM contracts, recorded by staff: upload_url, record, void. Never calls a provider. */
  oemContractWrite: <T>(body: Record<string, unknown>) =>
    call<T>("fni-oem-contracts", { method: "POST", body }),

  /** Read a sheet with Claude. Answers at once; the read runs in the background. */
  priceSheetParse: <T>(body: Record<string, unknown>) =>
    call<T>("fni-price-sheet-parse", { method: "POST", body }),
};
