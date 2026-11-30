// test/app-icon.test.mjs
//
// The browser-tab icon (favicon) is this app's mark in the DocuRide app
// switcher: same shape, same two colors. The same file is in every DocuRide
// app repo; it finds this repo's icon by where it lives.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const here = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(here(p), "utf8");

// [switcher key, tab icon, home-screen icon, pages that must link them (static sites only)]
const SITES = {
  "app/icon.svg": [null, "app/icon.svg", "app/apple-icon.png", []],
  "apps/ownership-planner/app/admin/icon.svg": ["PS", "apps/ownership-planner/app/admin/icon.svg", "apps/ownership-planner/app/admin/apple-icon.png", []],
  "docuride-icon.svg": ["R&R Reporting", "docuride-icon.svg", "apple-touch-icon.png", ["admin.html", "deals.html", "orgs.html"]],
};
// Next.js apps say which app they are in their title ("DocuRide FX", "DocuRide Rental").
const BY_TITLE = { HQ: "HQ", FX: "FX", "Document Center": "DC", Maintenance: "MX", Rental: "RT" };

const found = Object.keys(SITES).find((p) => existsSync(here(p)));
let [key, iconPath, applePath, pages] = SITES[found];
if (!key) {
  const title = /title:\s*"DocuRide ([^"]+)"/.exec(read("app/layout.tsx"))[1];
  key = BY_TITLE[title];
}

const switcherPath = ["public/docuride-switcher.js", "docuride-switcher.js", "apps/ownership-planner/public/docuride-switcher.js"].find((p) => existsSync(here(p)));
const win = {};
new Function("window", read(switcherPath))(win);
const look = win.DocuRideSwitcher.lookOf(key);

test("this app is one the switcher knows", () => {
  assert.ok(key, "app key");
  assert.notEqual(look.icon, win.DocuRideSwitcher.lookOf("no such app").icon, `${key} has its own mark`);
});

test("the tab icon draws the switcher's mark in the switcher's colors", () => {
  const svg = read(iconPath);
  const drawn = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(drawn, look.icon);
  assert.match(svg, new RegExp(`stop-color="${look.c1}"`));
  assert.match(svg, new RegExp(`stop-color="${look.c2}"`));
});

test("the home-screen icon is a PNG", () => {
  const png = readFileSync(here(applePath));
  assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
});

for (const page of pages) {
  test(`${page} links the tab and home-screen icons`, () => {
    const html = read(page);
    assert.match(html, new RegExp(`<link rel="icon" href="/${iconPath}" type="image/svg\\+xml">`));
    assert.match(html, new RegExp(`<link rel="apple-touch-icon" href="/${applePath}">`));
  });
}
