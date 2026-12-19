// Northern Virginia, next to the database (Supabase project in us-east-1 since
// the 2026-12-19 move from us-west-2): the PS server runs in Vercel's iad1,
// and every Edge Function it calls runs in us-east-1.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { detailsSource } from "./details-source.mjs";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("the PS server runs in Virginia", () => {
  const config = JSON.parse(read("apps/ownership-planner/vercel.json"));
  assert.deepEqual(config.regions, ["iad1"]);
});

test("every Edge Function call asks for Virginia", () => {
  const edge = read("apps/ownership-planner/lib/edge.ts");
  assert.match(edge, /export const FUNCTION_REGION = "us-east-1";/);
  assert.match(edge, /"x-region": FUNCTION_REGION,/);
  // One fetch to the functions, so the header covers every call.
  assert.equal((edge.match(/await fetch\(/g) ?? []).length, 1);
});

test("the root project (marketing and the R&R relay) is not changed", () => {
  const root = JSON.parse(read("vercel.json"));
  assert.equal(root.regions, undefined);
});

// ── Details: the DX1 check and the deal are read side by side ─────────────
test("Details starts the DX1 check before it reads the deal, and uses it as before", () => {
  const file = detailsSource();
  const page = file.slice(file.indexOf("export default async function DetailsPage("));
  const check = page.indexOf("const dx1Promise: Promise<Dx1CheckResult | null> = edge.dx1Check<Dx1CheckResult>(sessionId)");
  assert.ok(check > page.indexOf("if (!isSessionId(sessionId)) notFound();"), "never for a malformed id");
  assert.ok(check < page.indexOf("sheet = await edge.verifySheet<VerifySheet>(sessionId);"), "started before the deal is read");
  assert.ok(page.indexOf("const operator = await currentOperator();") < check, "only for signed-in staff");
  assert.equal((file.match(/edge\.dx1Check</g) ?? []).length, 1);
  assert.match(page, /const dx1 = await dx1Promise;/);
});
