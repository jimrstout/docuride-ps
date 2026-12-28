// test/docuride-switcher.test.mjs
//
// The app switcher (public/docuride-switcher.js): it reads the shared DocuRide
// sign-in, shows for everyone signed in, lists only their apps, marks the app
// the page belongs to, and holds Report a Problem. The same file is in every DocuRide app
// repo, next to the same docuride-switcher.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const candidates = ["public/docuride-switcher.js", "docuride-switcher.js", "apps/ownership-planner/public/docuride-switcher.js"];
const path = candidates.find((p) => existsSync(new URL(`../${p}`, import.meta.url)));
const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Run as a page would, with a stand-in window that has no page: the parts load, nothing mounts.
function load() {
  const win = {};
  new Function("window", source)(win);
  return win.DocuRideSwitcher;
}

const KEY = "sb-yowevfcferhbbmpmedqq-auth-token";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
function cookieFor(session, chunk = 3500) {
  const data = b64(JSON.stringify(session));
  const parts = [];
  for (let i = 0; i * chunk < data.length; i++) parts.push(`${KEY}.${i}=${data.slice(i * chunk, (i + 1) * chunk)}`);
  return ["other=1", ...parts].join("; ");
}
const session = { access_token: "tok", refresh_token: "ref", expires_at: 2000000000, user: { id: "u1", email: "x@y.z" } };

test("reads the shared sign-in cookie, chunked or not", () => {
  const sw = load();
  assert.deepEqual({ ...sw.readSession(cookieFor(session)) }, { token: "tok", user: "u1", expiresAt: 2000000000 });
  assert.deepEqual({ ...sw.readSession(cookieFor(session, 60)) }, { token: "tok", user: "u1", expiresAt: 2000000000 });
});

test("signed out, or an unreadable cookie, is no session", () => {
  const sw = load();
  assert.equal(sw.readSession(""), null);
  assert.equal(sw.readSession("other=1"), null);
  assert.equal(sw.readSession(`${KEY}.0=@@@`), null);
  assert.equal(sw.readSession(cookieFor({ ...session, access_token: "" })), null);
  assert.equal(sw.readSession(cookieFor({ ...session, user: null })), null);
});

test("an expired token waits for the app to refresh it", () => {
  const sw = load();
  const s = sw.readSession(cookieFor(session));
  assert.equal(sw.tokenExpired(s, 1000 * 1000), false);
  assert.equal(sw.tokenExpired(s, (2000000000 - 10) * 1000), true);
});

test("Report a Problem knows the platform, even when it isn't one of the person's apps", () => {
  const sw = load();
  const apps = [{ key: "AX", label: "Accounting", url: "https://ax.docuride.com/" }];
  assert.deepEqual({ ...sw.platformOf(apps, "ax.docuride.com") }, { key: "AX", name: "Accounting" });
  assert.deepEqual({ ...sw.platformOf(apps, "hq.docuride.com") }, { key: "HQ", name: "Headquarters" });
  assert.deepEqual({ ...sw.platformOf([], "rr.docuride.com") }, { key: "R&R Reporting", name: "R&R Reporting" });
  assert.deepEqual({ ...sw.platformOf([], "localhost") }, { key: null, name: "DocuRide" });
});

test("Report a Problem reads what the page says about itself, or falls back to its title", () => {
  const sw = load();
  assert.deepEqual({ ...sw.readPlace({ page: " A/P\n Statements ", store: "Parkersburg", storeId: "s1" }, "Title") }, { page: "A/P Statements", store: "Parkersburg", storeId: "s1" });
  assert.deepEqual({ ...sw.readPlace(undefined, "DocuRide FX") }, { page: "DocuRide FX", store: "", storeId: "" });
  assert.deepEqual({ ...sw.readPlace({ page: 7, store: null }, "T") }, { page: "T", store: "", storeId: "" });
});

test("only Accounting points a wrong bill to Report a Discrepancy", () => {
  const sw = load();
  assert.equal(sw.reportHint("AX"), "This is for problems with DocuRide itself. If a bill or amount is wrong, use Report a Discrepancy on that line.");
  assert.equal(sw.reportHint("FX"), "This is for problems with DocuRide itself.");
});

test("keeps only DocuRide https addresses, once each, in the server's order", () => {
  const sw = load();
  const rows = [
    { key: "HQ", label: "DocuRide HQ", url: "https://hq.docuride.com/" },
    { key: "FX", label: "DocuRide FX", url: "https://fx.docuride.com/" },
    { key: "FX", label: "dup", url: "https://fx.docuride.com/" },
    { key: "BAD", label: "x", url: "javascript:alert(1)" },
    { key: "HTTP", label: "x", url: "http://dc.docuride.com/" },
    { key: "ELSE", label: "x", url: "https://evil.example/" },
    { key: "R&R Reporting", label: "", url: "https://rr.docuride.com/admin" },
    null,
  ];
  const apps = sw.cleanApps(rows, "fx.docuride.com").map((a) => ({ ...a }));
  assert.deepEqual(apps.map((a) => a.key), ["HQ", "FX", "R&R Reporting"]);
  assert.equal(apps[2].label, "R&R Reporting");
  assert.deepEqual(sw.cleanApps(null, "x"), []);
  // A preview or localhost copy of an app may link to itself.
  assert.equal(sw.cleanApps([{ key: "FX", label: "FX", url: "https://fx-preview.vercel.app/" }], "fx-preview.vercel.app").length, 1);
});

test("marks the app this page belongs to by its address", () => {
  const sw = load();
  const apps = [
    { key: "HQ", label: "DocuRide HQ", url: "https://hq.docuride.com/" },
    { key: "R&R Reporting", label: "R&R Reporting", url: "https://rr.docuride.com/admin" },
  ];
  assert.equal(sw.currentKey(apps, "rr.docuride.com"), "R&R Reporting");
  assert.equal(sw.currentKey(apps, "HQ.docuride.com"), "HQ");
  assert.equal(sw.currentKey(apps, "localhost"), null);
});

test("names and colors match the HQ launcher", () => {
  const sw = load();
  assert.equal(sw.shortName("DocuRide FX"), "FX");
  assert.equal(sw.shortName("R&R Reporting"), "R&R Reporting");
  assert.equal(sw.lookOf("FX").c1, "#f97316");
  assert.equal(sw.lookOf("PS").c1, "#10b981");
  assert.equal(sw.lookOf("MX").c1, "#0e9f8e");
  assert.equal(sw.lookOf("RT").c1, "#eab308");
  assert.equal(sw.lookOf("VX").c1, "#0891b2");
  assert.equal(sw.lookOf("AX").c1, "#348260");
  assert.equal(sw.lookOf("NEW").c1, "#4f5bf5");
  // Every app has its own icon.
  const icons = ["HQ", "DC", "FX", "PS", "R&R Reporting", "MX", "RT", "VX", "AX"].map((k) => sw.lookOf(k).icon.join("|"));
  assert.equal(new Set(icons).size, icons.length);
});

test("is the same file in every DocuRide app", () => {
  // Update this when docuride-hq public/docuride-switcher.js changes, and copy the file to every app.
  const hash = createHash("sha256").update(source).digest("hex");
  assert.equal(hash, readFileSync(new URL("./docuride-switcher.sha256", import.meta.url), "utf8").trim());
});

test("each app has a line on what it is for; unknown apps have none", () => {
  const sw = load();
  for (const key of ["HQ", "DC", "FX", "PS", "R&R Reporting", "MX", "RT", "VX", "AX"]) assert.ok(sw.tagOf(key).length > 5, key);
  assert.equal(sw.tagOf("ZZ"), "");
});

test("remembers the open rail across every DocuRide app", () => {
  const sw = load();
  assert.equal(sw.readOpen(""), false);
  assert.equal(sw.readOpen("a=1; docuride-switcher-open=1"), true);
  assert.equal(sw.readOpen("docuride-switcher-open="), false);
  assert.equal(sw.openCookie(true, "fx.docuride.com", true), "docuride-switcher-open=1; Max-Age=31536000; Domain=.docuride.com; Path=/; SameSite=Lax; Secure");
  assert.equal(sw.openCookie(false, "rt.docuride.com", true), "docuride-switcher-open=; Max-Age=0; Domain=.docuride.com; Path=/; SameSite=Lax; Secure");
  assert.equal(sw.openCookie(true, "localhost", false), "docuride-switcher-open=1; Max-Age=31536000; Path=/; SameSite=Lax");
});

// Initials (Jim, 2026-12-21): kept in the one sign-in, user_metadata.initials,
// asked for in every app when missing, the same everywhere.
const person = { ...session, user: { id: "u1", email: "jim.stout@example.test", user_metadata: { full_name: "Jim R Stout", initials: "JRS" } } };

test("reads the signed-in person's initials, name and email from the shared sign-in", () => {
  const sw = load();
  assert.deepEqual({ ...sw.readPerson(cookieFor(person)) }, { id: "u1", initials: "JRS", name: "Jim R Stout", email: "jim.stout@example.test" });
  assert.equal(sw.readPerson(cookieFor(session)).initials, "");
  assert.equal(sw.readPerson("other=1"), null);
});

test("suggests initials from the full name, else the email, letters only", () => {
  const sw = load();
  assert.equal(sw.suggestInitials("Jim R. Stout"), "JRS");
  assert.equal(sw.suggestInitials("Émile Zola"), "EZ");
  assert.equal(sw.suggestInitials("Ana Beth Cara Dee Eve"), "ABCD");
  assert.equal(sw.suggestInitials("", "jim.stout@example.test"), "JS");
  assert.equal(sw.suggestInitials("", "123@example.test"), "");
});

test("accepts 2 to 4 letters A to Z, cleaned as typed", () => {
  const sw = load();
  assert.equal(sw.cleanInitials("j.r s"), "JRS");
  assert.equal(sw.cleanInitials("abcdef"), "ABCD");
  assert.equal(sw.validInitials("JS"), true);
  assert.equal(sw.validInitials("JRSX"), true);
  assert.equal(sw.validInitials("J"), false);
  assert.equal(sw.validInitials("jrs"), false);
});

test("a fresher record from Auth replaces the person but never the tokens", () => {
  const sw = load();
  const text = JSON.stringify(session);
  const next = JSON.parse(sw.sessionWithUser(text, { id: "u1", user_metadata: { initials: "JRS" } }));
  assert.equal(next.access_token, "tok");
  assert.equal(next.refresh_token, "ref");
  assert.equal(next.user.user_metadata.initials, "JRS");
  assert.equal(sw.sessionWithUser(text, { id: "someone-else" }), null);
});

test("a report's errors and requests lose sign-in codes and whatever follows a ?", () => {
  const sw = load();
  assert.equal(sw.scrub("Failed https://a.test/x?name=Lee  Bearer eyJhbGciOi.eyJzdWIi.sig"), "Failed https://a.test/x Bearer [removed]");
  assert.equal(sw.bareUrl("/functions/v1/ax-api?x=1#y", "https://ax.docuride.com/ap"), "https://ax.docuride.com/functions/v1/ax-api");
  assert.equal(sw.actionOf('{"action":"ap_list","customer":"Lee"}'), "ap_list");
  assert.equal(sw.actionOf('{"customer":"Lee"}'), "");
  assert.equal(sw.actionOf(null), "");
});

test("watching a page changes nothing about its requests, and keeps only the failures", async () => {
  const sw = load();
  const answers = { "/ok": { status: 200 }, "/bad": { status: 500 } };
  const gone = new TypeError("Failed to fetch");
  const calledOff = Object.assign(new Error("x"), { name: "AbortError" });
  const real = [];
  const win = {
    location: { href: "https://ax.docuride.com/" }, addEventListener() {}, console: { error() { real.push([...arguments]); } },
    fetch(u) { return u === "/gone" ? Promise.reject(gone) : u === "/off" ? Promise.reject(calledOff) : Promise.resolve(answers[u]); },
  };
  const log = sw.watchPage(win);
  assert.equal(await win.fetch("/ok"), answers["/ok"]);
  assert.equal(await win.fetch("/bad", { method: "post", body: '{"action":"save"}' }), answers["/bad"]);
  await assert.rejects(win.fetch("/gone"), (e) => e === gone);
  await assert.rejects(win.fetch("/off"), (e) => e === calledOff);
  assert.deepEqual([...log.failed].map((f) => [f.status, f.method, f.url, f.action]), [
    [500, "POST", "https://ax.docuride.com/bad", "save"],
    [0, "GET", "https://ax.docuride.com/gone", ""],
  ]);
  win.console.error("Broke", new Error("here"));
  assert.equal(real.length, 1);
  assert.equal(log.errors[0].message, "Broke Error: here");
  for (let i = 0; i < 40; i++) win.console.error("x");
  assert.equal(log.errors.length, 15);
});

test("the screenshot covers passwords, keys, and Social Security and card numbers", () => {
  const sw = load();
  for (const n of ["password", "API Key", "Social Security Number", "ssn", "cc-number", "Account Number", "Routing", "Driver's License No"]) assert.equal(sw.isSecretField([null, n]), true, n);
  for (const n of ["Customer Name", "Stock Number", "VIN", "Search Accounts", "Keyword"]) assert.equal(sw.isSecretField([null, n]), false, n);
  assert.ok(!/\d/.test(sw.coverNumbers("123-45-6789 and 4111 1111 1111 1111")));
  assert.equal(sw.coverNumbers("RO 12345, 304-555-0100, $1,234.56, 2026-12-28"), "RO 12345, 304-555-0100, $1,234.56, 2026-12-28");
});
