// docuride-switcher.js
//
// The DocuRide app switcher: a slim rail down the left edge with one tile per
// DocuRide app the signed-in person is assigned to, so they can hop between
// HQ, DC, FX, PS, R&R and whatever comes next in one click. It lists only the
// apps they are assigned to, and shows for everyone signed in, even with one
// app, because Report a Problem lives on it (Jim, 2026-12-25).
//
// The same file is in every DocuRide app repo (the reference copy is
// docuride-hq public/docuride-switcher.js; keep them identical, with
// test/docuride-switcher.test.mjs). A page turns it on with one tag:
//   <script src="/docuride-switcher.js" defer></script>
// Nothing else to wire up: it reads the one DocuRide sign-in (the shared
// docuride.com session cookie, see shared-session.ts / docuride-session.js),
// asks HQ's public.my_apps() which apps that person has, and keeps up with
// sign-ins and sign-outs in any app. Signed out: nothing shows.
//
// Which app is "here" comes from the page's address. The look (colors and
// icons) matches the HQ launcher. The list is cached for a few minutes per
// person in this tab, so moving between apps doesn't flash.
//
// The button at the bottom of the rail opens it beside the page to show each
// app's name and what it is for (it stays open, in every app, until closed), with an arrow on each to open it in a new
// tab. Every tile is a plain link, so Ctrl or Cmd click works too.
//
// Initials (Jim, 2026-12-21): a person's initials live in their one DocuRide
// sign-in, user_metadata.initials (AX stamps "AX:JRS:" with them), so setting
// them in any app sets them for all. Signed in without them, every app that
// loads this file asks for them before anything else ("Confirm your
// initials"), prefilled from their full name. The rail's initials button
// changes them. A page that asks for them itself (HQ) says so with
// <meta name="docuride-initials" content="page">, and this leaves the asking
// to it.
//
// Report a Problem (Jim, 2026-12-25): the button above the initials opens a
// short form about DocuRide itself, sent to HQ's hq-problems, which saves it to
// HQ's Problems tab and emails DocuRide. This file knows the person and the
// app. The page says where they are by setting
//   window.DocuRidePlace = { page: "A/P Statements", store: "Parkersburg", storeId: "<id>" }
// (React apps: app/lib/report-place.ts). All of it is optional: with no store
// the form asks for one, and with no page name the page's title is used.
(function (root) {
  "use strict";

  var SUPABASE_URL = "https://yowevfcferhbbmpmedqq.supabase.co";
  // Public by design: it identifies the project and grants nothing alone.
  var PUBLISHABLE_KEY = "sb_publishable_XdStWEITDlHWs47RZ1n3gg_nSIVY05Z";
  var SESSION_KEY = "sb-yowevfcferhbbmpmedqq-auth-token";
  var MAX_CHUNKS = 10;
  var CACHE_KEY = "docuride-switcher:v1";
  // Open or closed, shared by every DocuRide app (a docuride.com cookie), so
  // the opened rail stays open from app to app until the person closes it.
  var OPEN_COOKIE = "docuride-switcher-open";
  var CACHE_MS = 5 * 60 * 1000;
  var CHECK_MS = 3 * 1000; // only reads the cookie; it asks the server only when the person changes or the list is old
  var WIDTH = 60;
  var WIDE = 288; // the opened rail, laid over the page
  // Phones: a slim tab on the left edge instead of the rail. It fits in a
  // page's own side margin (16px), so it never sits on text or a control,
  // scrolled or not, and a thumb finds it by running off the edge.
  var TAB = 16;

  // The HQ launcher's colors and icons (docuride-hq app/ui/look.tsx LOOKS): each
  // app's own header mark, in its own colors. Keep the two lists the same.
  var DEFAULT_LOOK = { c1: "#4f5bf5", c2: "#8b5cf6", icon: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"] };
  var LOOKS = {
    HQ: { tag: "People, enterprises and who gets which app.", c1: "#6366f1", c2: "#a855f7", icon: ["M6 4h5.5a8 8 0 0 1 0 16H6z", "M10 9.5h2a2.5 2.5 0 0 1 0 5h-2"] },
    DC: { tag: "Deal documents, generated and checked.", c1: "#2563eb", c2: "#06b6d4", icon: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5", "M9 13h6", "M9 17h4"] },
    FX: { tag: "Fixed ops: parts and service.", c1: "#f97316", c2: "#f59e0b", icon: ["M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5a2.1 2.1 0 0 0 3 3l5.8-5.8a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"] },
    PS: { tag: "Protection & Support.", c1: "#10b981", c2: "#14b8a6", icon: ["M4 16a8 8 0 1 1 16 0", "M12 16l4-5", "M4 20h16"] },
    "R&R Reporting": { tag: "Reports sent on to your DMS.", c1: "#e11d48", c2: "#f97316", icon: ["M3 21h18", "M6 17v-5", "M11 17V7", "M16 17v-8", "M21 17V4"] },
    MX: { tag: "Facilities, rental fleet and vehicle upkeep.", c1: "#0e9f8e", c2: "#0ea5e9", icon: ["M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"] },
    RT: { tag: "Reservations, renters and the rental fleet.", c1: "#eab308", c2: "#65a30d", icon: ["M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M8 2v4", "M16 2v4", "M3 10h18", "M12 12v8.5", "M14.25 13.25h-3a1.5 1.5 0 0 0 0 3h1.5a1.5 1.5 0 0 1 0 3h-3"] },
    VX: { tag: "Variable ops: on-hand units, flooring and sales lists.", c1: "#0891b2", c2: "#7c3aed", icon: ["M6 3h12", "M6 21h12", "M7 3c0 5 10 5 10 9s-10 4-10 9", "M17 3c0 5-10 5-10 9s10 4 10 9"] },
    AX: { tag: "Accounting, bookkeeping, titlework and back-office admin.", c1: "#348260", c2: "#1A4331", icon: ["M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20", "M8 7h8", "M8 11h5"] },
  };

  // Each app's address and name, for Report a Problem when the person's own list
  // doesn't include the app they are in (HQ, for most people). The server has
  // the last word (public.modules).
  var HOMES = {
    "hq.docuride.com": ["HQ", "Headquarters"],
    "dc.docuride.com": ["DC", "Document Center"],
    "fx.docuride.com": ["FX", "Fixed Ops"],
    "ps.docuride.com": ["PS", "Protection & Support"],
    "rr.docuride.com": ["R&R Reporting", "R&R Reporting"],
    "mx.docuride.com": ["MX", "Maintenance"],
    "rt.docuride.com": ["RT", "Rental"],
    "vx.docuride.com": ["VX", "Variable Ops"],
    "ax.docuride.com": ["AX", "Accounting"],
  };

  // ── pure parts (tested in test/docuride-switcher.test.mjs) ─────────────

  function lookOf(key) {
    return LOOKS[key] || DEFAULT_LOOK;
  }

  /** A line on what the app is for, shown when the rail is opened. */
  function tagOf(key) {
    return (LOOKS[key] && LOOKS[key].tag) || "";
  }

  function shortName(label) {
    return String(label).replace(/^DocuRide /, "");
  }

  function fromBase64Url(data) {
    var bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /** The shared session's access token and person, from document.cookie text; null when signed out or unreadable. */
  function readSession(cookieText) {
    var jar = {};
    String(cookieText || "").split(";").forEach(function (part) {
      var eq = part.indexOf("=");
      if (eq > 0) jar[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    });
    var data = "";
    for (var i = 0; i < MAX_CHUNKS; i++) {
      var piece = jar[SESSION_KEY + "." + i];
      if (piece === undefined) break;
      data += piece;
    }
    if (!data) return null;
    try {
      var s = JSON.parse(fromBase64Url(data));
      if (!s || typeof s.access_token !== "string" || !s.access_token) return null;
      var user = s.user && typeof s.user.id === "string" ? s.user.id : null;
      if (!user) return null;
      return { token: s.access_token, user: user, expiresAt: Number(s.expires_at) || 0 };
    } catch (e) {
      return null;
    }
  }

  /** The session's raw JSON text from document.cookie text, or null. */
  function readSessionText(cookieText) {
    var jar = {};
    String(cookieText || "").split(";").forEach(function (part) {
      var eq = part.indexOf("=");
      if (eq > 0) jar[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    });
    var data = "";
    for (var i = 0; i < MAX_CHUNKS; i++) {
      var piece = jar[SESSION_KEY + "." + i];
      if (piece === undefined) break;
      data += piece;
    }
    if (!data) return null;
    try {
      return fromBase64Url(data);
    } catch (e) {
      return null;
    }
  }

  /** Who is signed in, for the initials: id, initials ("" when none), full name and email. Null when signed out. */
  function readPerson(cookieText) {
    var text = readSessionText(cookieText);
    if (!text) return null;
    try {
      var u = JSON.parse(text).user;
      if (!u || typeof u.id !== "string") return null;
      var meta = u.user_metadata || {};
      var name = typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string" ? meta.name : "";
      return {
        id: u.id,
        initials: typeof meta.initials === "string" ? meta.initials.trim() : "",
        name: name.trim(),
        email: typeof u.email === "string" ? u.email : "",
      };
    } catch (e) {
      return null;
    }
  }

  // Initials: plain A to Z, uppercase, 2 to 4 letters. The same rules as
  // docuride-hq app/lib/initials.ts.
  var INITIALS_MAX = 4;
  function cleanInitials(raw) {
    if (typeof raw !== "string") return "";
    return raw.normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, INITIALS_MAX);
  }
  function validInitials(v) {
    return typeof v === "string" && /^[A-Z]{2,4}$/.test(v);
  }
  /** The first letter of each word of the full name; with no name, of the parts of the email before the @. */
  function suggestInitials(name, email) {
    function from(t) {
      return t
        .split(/\s+/)
        .map(function (w) {
          return cleanInitials(w).charAt(0);
        })
        .join("")
        .slice(0, INITIALS_MAX);
    }
    var byName = from(String(name || "").trim());
    if (byName) return byName;
    return from(String(email || "").split("@")[0].replace(/[._+-]+/g, " ").replace(/\d+/g, " "));
  }

  /**
   * The session JSON text with its person swapped for a fresher copy from
   * Auth (after their initials change), tokens untouched; null if it isn't
   * the same person.
   */
  function sessionWithUser(sessionText, user) {
    try {
      var s = JSON.parse(sessionText);
      if (!s || !s.user || !user || s.user.id !== user.id) return null;
      s.user = user;
      return JSON.stringify(s);
    } catch (e) {
      return null;
    }
  }

  /** True when the token has run out (or will within 30 seconds): the app it belongs to refreshes it, not us. */
  function tokenExpired(session, nowMs) {
    return session.expiresAt > 0 && session.expiresAt - 30 <= nowMs / 1000;
  }

  /** Clean rows from my_apps: an https address on docuride.com (or this page's own host) and a key. */
  function cleanApps(rows, hostname) {
    if (!Array.isArray(rows)) return [];
    var seen = {};
    return rows.filter(function (r) {
      if (!r || typeof r.key !== "string" || typeof r.url !== "string" || seen[r.key]) return false;
      var host;
      try {
        var u = new URL(r.url);
        if (u.protocol !== "https:") return false;
        host = u.hostname.toLowerCase();
      } catch (e) {
        return false;
      }
      if (!(host === "docuride.com" || /\.docuride\.com$/.test(host) || host === String(hostname).toLowerCase())) return false;
      seen[r.key] = true;
      return true;
    }).map(function (r) {
      return { key: r.key, label: typeof r.label === "string" && r.label ? r.label : r.key, url: r.url };
    });
  }

  /** The key of the app this page belongs to: the one whose address is on this host. */
  function currentKey(apps, hostname) {
    var host = String(hostname).toLowerCase();
    for (var i = 0; i < apps.length; i++) {
      try {
        if (new URL(apps[i].url).hostname.toLowerCase() === host) return apps[i].key;
      } catch (e) {
        /* skipped by cleanApps already */
      }
    }
    return null;
  }

  /** True when the person left the rail open, from document.cookie text. */
  function readOpen(cookieText) {
    return String(cookieText || "").split(";").some(function (part) {
      return part.trim() === OPEN_COOKIE + "=1";
    });
  }

  /** The cookie that remembers open or closed: on docuride.com for every app, else this host only. */
  function openCookie(open, hostname, secure) {
    var host = String(hostname).toLowerCase();
    var domain = host === "docuride.com" || /\.docuride\.com$/.test(host) ? "; Domain=.docuride.com" : "";
    return OPEN_COOKIE + "=" + (open ? "1; Max-Age=31536000" : "; Max-Age=0") + domain + "; Path=/; SameSite=Lax" + (secure ? "; Secure" : "");
  }

  /** The platform a report is about: { key, name }, from the person's apps, else from the page's address. */
  function platformOf(apps, hostname) {
    var key = currentKey(apps, hostname);
    for (var i = 0; key && i < apps.length; i++) if (apps[i].key === key) return { key: key, name: shortName(apps[i].label) };
    var home = HOMES[String(hostname).toLowerCase()];
    return home ? { key: home[0], name: home[1] } : { key: null, name: "DocuRide" };
  }

  /** What the page says about itself (window.DocuRidePlace), cleaned: { page, store, storeId }, each "" when not given. */
  function readPlace(place, title) {
    function t(v, max) {
      return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
    }
    var p = place && typeof place === "object" ? place : {};
    return { page: t(p.page, 160) || t(title, 160), store: t(p.store, 120), storeId: t(p.storeId, 60) };
  }

  // What went wrong lately on this page, for a report: the last errors, and the
  // last requests that failed. Kept in memory only, and sent only with a report.
  // Never what a request carried, beyond the name of the action it asked for.
  var KEEP = 15;

  /** One line of an error, with sign-in codes and what follows a "?" in a link taken out. */
  function scrub(v) {
    return String(v === null || v === undefined ? "" : v)
      .replace(/(https?:\/\/[^\s?#"'<>)]+)[?#][^\s"'<>)]*/g, "$1")
      .replace(/eyJ[\w-]{6,}(\.[\w-]*)*/g, "[removed]")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);
  }
  /** "yowevfcferhbbmpmedqq.supabase.co/functions/v1/ax-api": where a request went, and nothing after it. */
  function bareUrl(v, base) {
    try {
      var u = new URL(String(v), base);
      return (u.origin + u.pathname).slice(0, 300);
    } catch (e) {
      return "";
    }
  }
  /** The name of the action a request asked for ({ "action": "ap_overview", ... }), or "". */
  function actionOf(body) {
    var m = typeof body === "string" ? /"action"\s*:\s*"([\w.-]{1,60})"/.exec(body.slice(0, 2000)) : null;
    return m ? m[1] : "";
  }

  /** Starts keeping them. Watching only: every error and every request goes on exactly as it was. */
  function watchPage(win) {
    var log = { opened: new Date().toISOString(), errors: [], failed: [] };
    function keep(list, item) {
      item.at = new Date().toISOString();
      list.push(item);
      if (list.length > KEEP) list.shift();
    }
    function failed(status, method, url, action) {
      var u = bareUrl(url, win.location.href);
      if (u) keep(log.failed, { status: status, method: method, url: u, action: action });
    }
    function said(v) {
      if (v && typeof v === "object" && "message" in v) return (v.name || "Error") + ": " + v.message;
      if (typeof v !== "object") return String(v);
      try {
        return JSON.stringify(v);
      } catch (e) {
        return String(v);
      }
    }
    win.addEventListener(
      "error",
      function (e) {
        var t = e.target;
        if (t && t !== win && (t.src || t.href)) failed(0, "GET", t.src || t.href, "");
        else if (e.message) keep(log.errors, { message: scrub(e.message + (e.filename ? " at " + bareUrl(e.filename, win.location.href) + ":" + (e.lineno || 0) : "")) });
      },
      true
    );
    win.addEventListener("unhandledrejection", function (e) {
      keep(log.errors, { message: scrub(said(e.reason)) });
    });
    var con = win.console;
    var logError = con && con.error;
    if (logError) {
      con.error = function () {
        try {
          keep(log.errors, { message: scrub([].slice.call(arguments).map(said).join(" ")) });
        } catch (e) {
          /* never in the way of the page */
        }
        return logError.apply(con, arguments);
      };
    }
    var fetch = win.fetch;
    if (fetch) {
      win.fetch = function (input, init) {
        var sent = fetch.apply(this === undefined ? win : this, arguments);
        try {
          var url = input && typeof input === "object" && "url" in input ? input.url : String(input);
          var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
          var action = actionOf(init && init.body);
          sent.then(
            function (r) {
              if (r.status >= 400) failed(r.status, method, url, action);
            },
            function (e) {
              // A request the page itself called off isn't a problem.
              if (!e || e.name !== "AbortError") failed(0, method, url, action);
            }
          );
        } catch (e) {
          /* never in the way of the page */
        }
        return sent;
      };
    }
    return log;
  }

  /** The details sent with a report. */
  function detailsOf(win, log) {
    var scr = win.screen || {};
    return {
      title: String(win.document.title || "").slice(0, 200),
      window: win.innerWidth + " x " + win.innerHeight,
      screen: (scr.width || 0) + " x " + (scr.height || 0),
      zoom: Math.round((win.devicePixelRatio || 1) * 100) / 100,
      touch: Boolean(win.navigator && win.navigator.maxTouchPoints > 0),
      opened: log.opened,
      errors: log.errors.slice(),
      failed: log.failed.slice(),
    };
  }

  // ── the screenshot ───────────────────────────────────────────────────
  // Drawn from the page itself, so no permission is asked, by html2canvas-pro:
  // one copy, on HQ, fetched only when someone opens the form.
  var CAMERA = "https://hq.docuride.com/docuride-screenshot.js";
  var SECRET_FIELD = /pass(word|code)|secret|token|api.?key|\bkey\b|\bssn\b|social.?sec|routing|account.?(no\b|num)|card.?(no\b|num)|\bcvv|\bcvc|cc-|licen[sc]e.?(no\b|num)/i;

  /** Covers Social Security and card numbers in a line of text. */
  function coverNumbers(t) {
    return t.replace(/\b\d{3}-\d{2}-\d{4}\b/g, "\u2022\u2022\u2022-\u2022\u2022-\u2022\u2022\u2022\u2022").replace(/\b(?:\d{4}[ -]){3}\d{1,4}\b/g, "\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022");
  }
  /** True for a field that holds a password, a key, or an ID, bank or card number. */
  function isSecretField(names) {
    return SECRET_FIELD.test(names.join(" "));
  }
  // Runs on the copy the picture is drawn from, never the page itself.
  function coverSecrets(doc) {
    [].forEach.call(doc.querySelectorAll("input,textarea"), function (f) {
      var type = (f.getAttribute("type") || "text").toLowerCase();
      if (/^(hidden|checkbox|radio|submit|button|reset|image|range|color|file)$/.test(type)) return;
      var label = f.id && doc.querySelector('label[for="' + f.id.replace(/["\\]/g, "\\$&") + '"]');
      label = label || (f.closest && f.closest("label"));
      var names = [f.name, f.id, f.getAttribute("autocomplete"), f.getAttribute("aria-label"), f.getAttribute("placeholder"), label && label.textContent];
      var v = f.value ? (type === "password" || isSecretField(names) ? "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" : coverNumbers(f.value)) : "";
      if (type === "password") f.setAttribute("type", "text");
      if (v !== f.value) {
        f.value = v;
        if (f.tagName === "TEXTAREA") f.textContent = v;
        else f.setAttribute("value", v);
      }
    });
    var walk = doc.createTreeWalker(doc.body, 4);
    while (walk.nextNode()) {
      var n = walk.currentNode;
      var c = coverNumbers(n.data);
      if (c !== n.data) n.data = c;
    }
  }
  var camera = null;
  function loadCamera(win) {
    if (typeof win.html2canvas === "function") return Promise.resolve(win.html2canvas);
    if (!camera) {
      camera = new Promise(function (resolve, reject) {
        var s = win.document.createElement("script");
        s.src = CAMERA;
        s.async = true;
        s.onload = function () {
          if (typeof win.html2canvas === "function") resolve(win.html2canvas);
          else reject(new Error("no camera"));
        };
        s.onerror = function () {
          camera = null; // try again next time
          reject(new Error("no camera"));
        };
        win.document.head.appendChild(s);
      });
    }
    return camera;
  }
  /** The part of the page on screen, as a JPEG data: link. */
  function takeScreenshot(win) {
    var doc = win.document;
    // On a very long page, rows far below the screen are left out, so typing isn't held up.
    var long = doc.getElementsByTagName("*").length > 4000;
    return loadCamera(win)
      .then(function (draw) {
        return draw(doc.body, {
          backgroundColor: "#ffffff",
          logging: false,
          useCORS: true,
          scale: Math.min(win.devicePixelRatio || 1, 1.5),
          x: win.scrollX,
          y: win.scrollY,
          width: win.innerWidth,
          height: win.innerHeight,
          windowWidth: win.innerWidth,
          windowHeight: win.innerHeight,
          ignoreElements: function (n) {
            if (n.tagName === "DOCURIDE-REPORT" || n.tagName === "IFRAME" || n.tagName === "SCRIPT") return true;
            return long && (n.tagName === "TR" || n.tagName === "LI") && n.getBoundingClientRect().top > win.innerHeight * 2;
          },
          onclone: coverSecrets,
        });
      })
      .then(function (pic) {
        var k = Math.min(1, 1600 / Math.max(pic.width, pic.height));
        var c = doc.createElement("canvas");
        c.width = Math.max(1, Math.round(pic.width * k));
        c.height = Math.max(1, Math.round(pic.height * k));
        c.getContext("2d").drawImage(pic, 0, 0, c.width, c.height);
        return c.toDataURL("image/jpeg", 0.75);
      });
  }

  /** The line under the form: it is for DocuRide itself, not for a wrong bill. */
  function reportHint(key) {
    return "This is for problems with DocuRide itself." + (key === "AX" ? " If a bill or amount is wrong, use Report a Discrepancy on that line." : "");
  }

  // ── the page ─────────────────────────────────────────────────────────

  var STYLE =
    ":host{all:initial}" +
    "*{box-sizing:border-box}" +
    ".rail{position:fixed;z-index:2147483000;left:0;top:0;bottom:0;width:" + WIDTH + "px;display:flex;flex-direction:column;padding:14px 10px 10px;overflow:hidden;" +
    "background:linear-gradient(180deg,rgba(36,43,68,.98),rgba(27,33,54,.98));border-right:1px solid rgba(255,255,255,.1);" +
    "box-shadow:1px 0 24px rgba(0,0,0,.25);transition:width .18s ease,box-shadow .18s;font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".rail.wide{width:" + WIDE + "px;background:#1f2540}" +
    ".list{display:flex;flex-direction:column;gap:10px;flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:none}" +
    ".item{position:relative;display:flex;align-items:center;gap:4px;border-radius:13px}" +
    ".app{position:relative;display:flex;align-items:center;gap:12px;flex:1;min-width:0;border-radius:12px;outline:none;color:#f5f7ff;text-decoration:none;-webkit-tap-highlight-color:transparent}" +
    ".ico{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;color:#fff;background:linear-gradient(135deg,var(--c1),var(--c2));" +
    "box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);opacity:.9;transition:opacity .15s,transform .15s,filter .15s,box-shadow .15s}" +
    ".ico svg{width:20px;height:20px}" +
    ".app:hover .ico,.app:focus-visible .ico{opacity:1;filter:none;transform:translateY(-1px);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16),0 6px 18px -6px var(--c1)}" +
    ".app:focus-visible .ico{box-shadow:0 0 0 2px #1f2540,0 0 0 4px #fff}" +
    ".app[aria-current=page] .ico{opacity:1;filter:none;box-shadow:0 0 0 2px #1f2540,0 0 0 4px rgba(255,255,255,.85),0 8px 22px -8px var(--c1)}" +
    ".rail .app[aria-current=page]::before{content:'';position:absolute;left:-10px;top:9px;bottom:9px;width:4px;border-radius:0 4px 4px 0;background:linear-gradient(180deg,var(--c1),var(--c2))}" +
    ".tip{position:fixed;left:" + (WIDTH - 6) + "px;transform:translate(-4px,-50%);white-space:nowrap;pointer-events:none;opacity:0;" +
    "padding:6px 10px;border-radius:8px;font-size:13px;font-weight:600;letter-spacing:.01em;color:#f5f7ff;background:#151a2e;border:1px solid rgba(255,255,255,.1);" +
    "box-shadow:0 8px 24px rgba(0,0,0,.35);transition:opacity .12s,transform .12s}" +
    ".app:hover .tip,.app:focus-visible .tip{opacity:1;transform:translate(0,-50%)}" +
    ".here{display:block;font-size:11px;font-weight:500;color:#a5adcb;margin-top:1px}" +
    ".txt,.nt,.hint{display:none}" +
    ".wide .tip{display:none}" +
    ":is(.wide,.sheet) .item:hover,:is(.wide,.sheet) .item:focus-within{background:rgba(255,255,255,.06)}" +
    ":is(.wide,.sheet) .item:has(.app[aria-current=page]){background:rgba(255,255,255,.07)}" +
    ":is(.wide,.sheet) .app{padding:4px 0 4px 4px}" +
    ":is(.wide,.sheet) .txt{display:block;min-width:0;line-height:1.3}" +
    ".txt b{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700;white-space:nowrap}" +
    ".txt b i{font-style:normal;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#0d1120;background:#c7cde3;border-radius:5px;padding:1px 5px}" +
    ".txt small{display:block;margin-top:2px;font-size:12px;font-weight:500;color:#a5adcb}" +
    ":is(.wide,.sheet) .nt{display:grid;flex:none;place-items:center;width:32px;height:32px;margin-right:4px;border-radius:9px;color:#8a93b4;text-decoration:none;outline:none}" +
    ".nt:hover,.nt:focus-visible{color:#fff;background:rgba(255,255,255,.1)}" +
    ".nt:focus-visible{box-shadow:0 0 0 2px #fff}" +
    ".nt svg{width:16px;height:16px}" +
    ".toggle{flex:none;display:flex;align-items:center;gap:12px;width:100%;height:40px;margin-top:10px;padding:0 10px;border:0;border-radius:12px;" +
    "background:transparent;color:#8a93b4;font:inherit;font-size:13px;font-weight:600;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".toggle:hover,.toggle:focus-visible{color:#fff;background:rgba(255,255,255,.07);outline:none}" +
    ".toggle:focus-visible{box-shadow:0 0 0 2px #fff}" +
    ".toggle svg{flex:none;width:20px;height:20px;transition:transform .18s}" +
    ".wide .toggle svg{transform:rotate(180deg)}" +
    ".toggle span{display:none}.wide .toggle span{display:inline}" +
    ":is(.wide,.sheet) .hint{display:block;padding:10px 8px 2px;font-size:11.5px;line-height:1.45;color:#959ebf}" +
    ".hint kbd{font:inherit;font-weight:700;color:#c7cde3}" +
    ".me{flex:none;display:flex;align-items:center;gap:12px;width:100%;margin-top:10px;padding:0;border:0;border-radius:12px;background:transparent;color:#f5f7ff;font:inherit;text-align:left;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".me .ini{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;font-size:12.5px;font-weight:800;letter-spacing:.04em;color:#e6e9f5;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}" +
    ".me:hover .ini,.me:focus-visible .ini{background:rgba(255,255,255,.16);color:#fff}" +
    ".me:focus-visible{outline:none}.me:focus-visible .ini{box-shadow:0 0 0 2px #1f2540,0 0 0 4px #fff}" +
    ".me .mt{display:none;line-height:1.3}" +
    ":is(.wide,.sheet) .me .mt{display:block}" +
    ".me .mt b{display:block;font-size:13px;font-weight:700}.me .mt small{display:block;font-size:12px;font-weight:500;color:#a5adcb}" +
    ":is(.wide,.sheet) .me:hover,:is(.wide,.sheet) .me:focus-visible{background:rgba(255,255,255,.06)}" +
    ".sheet .me{margin-top:4px;padding:4px}.sheet .me .ini{width:36px;height:36px;border-radius:10px}" +
    // Report a Problem: a small icon over its name on the slim rail, a full row when the names show.
    ".rp{flex:none;display:flex;flex-direction:column;align-items:center;gap:5px;width:52px;margin:10px -6px 0;padding:8px 0;border:0;border-radius:12px;background:transparent;color:#d5daeb;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".rp svg{flex:none;width:19px;height:19px}" +
    ".rp span{font-size:10.5px;font-weight:600;line-height:1.25;text-align:center}" +
    ".rp:hover,.rp:focus-visible{color:#fff;background:rgba(255,255,255,.1);outline:none}" +
    ".rp:focus-visible{box-shadow:0 0 0 2px #fff}" +
    ":is(.wide,.sheet) .rp{flex-direction:row;gap:12px;width:100%;margin:10px 0 0;padding:0;color:#f5f7ff}" +
    ":is(.wide,.sheet) .rp i{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}" +
    ":is(.wide,.sheet) .rp span{font-size:13px;font-weight:700}" +
    ".rp i{display:grid;font-style:normal}" +
    ".sheet .rp{margin-top:4px;padding:4px}.sheet .rp i{width:36px;height:36px;border-radius:10px}" +
    ".fab,.sheet{display:none}" +
    "@media (max-width:720px){" +
    ".rail{display:none}" +
    ".fab{display:grid;place-items:center;position:fixed;z-index:2147483000;left:0;bottom:calc(14px + env(safe-area-inset-bottom,0px));width:" + TAB + "px;height:64px;padding:0;border-radius:0 10px 10px 0;" +
    "border:1px solid rgba(255,255,255,.18);border-left:0;color:#fff;background:linear-gradient(135deg,var(--c1),var(--c2));box-shadow:0 8px 22px -8px rgba(0,0,0,.55),0 4px 14px -8px var(--c1);cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".fab svg{width:12px;height:12px}" +
    ".fab:focus-visible{outline:2px solid #fff;outline-offset:2px}" +
    ".sheet{position:fixed;z-index:2147483001;left:" + (TAB + 10) + "px;bottom:calc(14px + env(safe-area-inset-bottom,0px));width:300px;max-width:calc(100vw - " + (TAB + 24) + "px);max-height:calc(100vh - 100px);overflow-y:auto;padding:8px;border-radius:16px;" +
    "background:#1f2540;border:1px solid rgba(255,255,255,.12);box-shadow:0 18px 48px rgba(0,0,0,.5);font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".sheet.open{display:flex;flex-direction:column;gap:2px}" +
    ".sheet .head{padding:6px 8px 8px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8a93b4}" +
    ".sheet .ico{width:36px;height:36px;border-radius:10px;opacity:1}" +
    ".sheet .ico svg{width:18px;height:18px}" +
    ".sheet .nt{width:40px;height:40px}" +
    ".sheet .hint{display:none}" +
    "}" +
    "@media (prefers-reduced-motion:reduce){.rail,.ico,.tip,.toggle svg{transition:none}}" +
    "@media print{.rail,.fab,.sheet{display:none!important}}";

  // The initials dialog, in its own shadow root over the whole page.
  var ASK_STYLE =
    ":host{all:initial}" +
    "*{box-sizing:border-box}" +
    ".veil{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:20px;background:rgba(6,9,20,.72);" +
    "-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".card{width:100%;max-width:400px;padding:28px;border-radius:22px;color:#f5f7ff;background:linear-gradient(180deg,#242b48,#1b2138);" +
    "border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 80px -20px rgba(0,0,0,.7);text-align:center}" +
    "h2{margin:0 0 8px;font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-.02em}" +
    "h2 span{background:linear-gradient(90deg,#a5b4ff,#d8b4fe,#67e8f9);-webkit-background-clip:text;background-clip:text;color:transparent}" +
    "p{margin:0 0 20px;font-size:14.5px;line-height:1.5;color:#a9b2c8}" +
    "label{display:block;text-align:left;font-size:13px;font-weight:600;color:#c4cbe0}" +
    "input{display:block;width:100%;height:64px;margin-top:6px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(5,8,18,.55);color:#fff;" +
    "font:inherit;font-size:32px;font-weight:800;letter-spacing:.3em;text-align:center;text-transform:uppercase;outline:none}" +
    "input:focus{border-color:#8b93ff;box-shadow:0 0 0 4px rgba(124,134,255,.25)}" +
    ".small{margin:8px 0 0;font-size:13px;color:#8f98b2}" +
    ".bad{margin:0 0 14px;padding:10px 12px;border-radius:10px;font-size:13.5px;text-align:left;color:#ffd3d3;background:rgba(239,68,68,.16);border:1px solid rgba(239,68,68,.35)}" +
    ".go{display:block;width:100%;height:48px;margin-top:18px;border:0;border-radius:12px;color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer;" +
    "background:linear-gradient(90deg,#6366f1,#a855f7,#3b82f6)}" +
    ".go:disabled{opacity:.6;cursor:default}" +
    ".alt{display:inline-block;margin-top:12px;padding:4px;border:0;background:none;color:#b4bcff;font:inherit;font-size:14px;font-weight:600;cursor:pointer}" +
    ".go:focus-visible,.alt:focus-visible{outline:2px solid #fff;outline-offset:2px}";

  // The Report a Problem form, in its own shadow root over the whole page.
  var REPORT_STYLE =
    ":host{all:initial}" +
    "*{box-sizing:border-box}" +
    "[hidden]{display:none!important}" +
    ".veil{position:fixed;inset:0;z-index:2147483500;display:grid;place-items:center;padding:16px;background:rgba(6,9,20,.5);" +
    "font-family:'Plus Jakarta Sans Variable','Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',sans-serif;color:#101628;color-scheme:light}" +
    ".card{display:flex;flex-direction:column;width:100%;max-width:520px;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);border-radius:16px;overflow:hidden;background:#fff;box-shadow:0 30px 80px -20px rgba(0,0,0,.6)}" +
    ".head{flex:none;display:flex;align-items:center;gap:11px;padding:15px 20px;color:#fff;background:#242b48}" +
    ".head svg{width:20px;height:20px}" +
    "h2{margin:0;font-size:18px;line-height:1.25;font-weight:700;letter-spacing:-.01em}" +
    ".body{padding:18px 20px 20px;overflow-y:auto;overscroll-behavior:contain}" +
    ".lab{display:block;margin:0 0 6px;padding:0;font-size:14px;font-weight:700;line-height:1.35}" +
    "textarea,select{display:block;width:100%;margin:0;border:1px solid #cfd5e2;border-radius:10px;background:#fff;color:#101628;font:inherit;font-size:14.5px;line-height:1.4;outline:none}" +
    "textarea{height:92px;min-height:72px;padding:10px 12px;resize:vertical}" +
    "select{height:42px;padding:0 34px 0 12px;appearance:none;-webkit-appearance:none;cursor:pointer;background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='none' stroke='%235b6478' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 4.5l3 3 3-3'/%3E%3C/svg%3E\");background-repeat:no-repeat;background-position:right 12px center}" +
    "textarea:focus,select:focus{border-color:#4a568f;box-shadow:0 0 0 3px rgba(74,86,143,.2)}" +
    ".f{margin:0 0 16px;padding:0;border:0;min-width:0}" +
    ".two{display:grid;grid-template-columns:1fr 1fr;gap:10px}" +
    ".opt{display:flex;align-items:center;gap:10px;min-height:42px;padding:0 12px;border:1px solid #cfd5e2;border-radius:10px;font-size:14.5px;font-weight:600;cursor:pointer}" +
    ".opt:has(input:checked){border-color:#4a568f;box-shadow:inset 0 0 0 1px #4a568f}" +
    ".opt:has(input:focus-visible){outline:3px solid rgba(74,86,143,.35);outline-offset:1px}" +
    ".opt input{flex:none;appearance:none;-webkit-appearance:none;width:18px;height:18px;margin:0;border:1.5px solid #cfd5e2;border-radius:50%;background:#fff;cursor:pointer;outline:none}" +
    ".opt input:checked{border:6px solid #4a568f}" +
    "dl{margin:0;border:1px solid #dfe3ec;border-radius:10px;background:#f8fafa;font-size:14px;line-height:1.4;overflow:hidden}" +
    "dl div{display:grid;grid-template-columns:82px minmax(0,1fr);gap:10px;padding:7px 12px}" +
    "dl div+div{border-top:1px solid #dfe3ec}" +
    "dt{color:#5b6478}dd{margin:0;font-weight:600;overflow-wrap:anywhere}" +
    ".shot{display:flex;align-items:center;gap:14px;margin:12px 0 0;min-height:66px;font-size:13px;line-height:1.45;color:#5b6478}" +
    ".shot span{flex:none;display:block;width:104px;height:66px;overflow:hidden;border:1px solid #cfd5e2;border-radius:8px;background:#fff}" +
    ".shot img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}" +
    ".shot button{display:block;height:auto;margin:2px 0 0;padding:3px 0;border:0;background:none;color:#3a4570;font-size:13.5px;text-decoration:underline}" +
    ".hint{margin:12px 0 0;font-size:13px;line-height:1.45;color:#5b6478}" +
    ".bad{margin:14px 0 0;padding:9px 12px;border-radius:10px;font-size:13.5px;font-weight:600;line-height:1.4;color:#a51d24;background:#fdecec}" +
    ".acts{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}" +
    "button{height:42px;padding:0 18px;border-radius:10px;font:inherit;font-size:14.5px;font-weight:700;cursor:pointer}" +
    ".no{border:1px solid #cfd5e2;background:#fff;color:#101628}.no:hover{border-color:#8b94a8}" +
    ".go{border:0;background:#3a4570;color:#fff}.go:hover{background:#2f395f}.go:disabled{opacity:.6;cursor:default}" +
    "button:focus-visible{outline:3px solid rgba(74,86,143,.45);outline-offset:2px}" +
    ".sent{margin:0;font-size:15px;line-height:1.5}.sent b{display:block;margin-bottom:4px;font-size:17px}" +
    "@media (max-width:720px){textarea,select{font-size:16px}.veil{padding:12px}.body{padding:16px}.head{padding:14px 16px}.acts button{flex:1}.two{grid-template-columns:2fr 3fr}.opt{white-space:nowrap}}" +
    "@media (max-width:350px){.two{grid-template-columns:1fr}}" +
    "@media print{.veil{display:none}}";

  // Room for the rail, set on the page itself (outside the shadow root). A page
  // with its own fixed left-hand panel moves it over by
  // var(--docuride-switcher-width, 0px).
  // Opened, the rail sits beside the page (the page moves over) rather than
  // covering it, since it stays open until the person closes it.
  var PAGE_STYLE =
    "@media (min-width:721px){html.docuride-switcher-on{--docuride-switcher-width:" + WIDTH + "px}" +
    "html.docuride-switcher-on body{padding-left:" + WIDTH + "px!important}" +
    "html.docuride-switcher-on.docuride-switcher-wide{--docuride-switcher-width:" + WIDE + "px}" +
    "html.docuride-switcher-on.docuride-switcher-wide body{padding-left:" + WIDE + "px!important}}" +
    "@media print{html.docuride-switcher-on{--docuride-switcher-width:0px}html.docuride-switcher-on body{padding-left:0!important}}";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var NEW_TAB_ICON = ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"];
  var REPORT_ICON = ["M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z", "M12.5 7.7v4.4", "M12.5 15.4h.01"];
  var OPEN_ICON = ["M6 17l5-5-5-5", "M13 17l5-5-5-5"];

  function svg(doc, paths) {
    var el = doc.createElementNS(SVG_NS, "svg");
    el.setAttribute("viewBox", "0 0 24 24");
    el.setAttribute("fill", "none");
    el.setAttribute("stroke", "currentColor");
    el.setAttribute("stroke-width", "1.9");
    el.setAttribute("stroke-linecap", "round");
    el.setAttribute("stroke-linejoin", "round");
    el.setAttribute("aria-hidden", "true");
    paths.forEach(function (d) {
      var p = doc.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      el.appendChild(p);
    });
    return el;
  }

  function icon(doc, key) {
    var look = lookOf(key);
    var span = doc.createElement("span");
    span.className = "ico";
    span.style.setProperty("--c1", look.c1);
    span.style.setProperty("--c2", look.c2);
    span.appendChild(svg(doc, look.icon));
    return span;
  }

  function text(doc, tag, cls, value) {
    var el = doc.createElement(tag);
    el.className = cls;
    el.textContent = value;
    return el;
  }

  // me: { initials, edit } for the initials button, or null for none.
  // report: opens Report a Problem.
  function mountInto(win, apps, me, report) {
    var doc = win.document;
    var here = currentKey(apps, win.location.hostname);
    var host = doc.createElement("docuride-switcher");
    var shadow = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var style = doc.createElement("style");
    style.textContent = STYLE;
    shadow.appendChild(style);

    // One app: its link (same tab) and, when the list is open, a small
    // button that opens it in a new tab. Ctrl or Cmd click, or a middle
    // click, opens a new tab anywhere, since every tile is a plain link.
    function item(a, withTip) {
      var name = shortName(a.label);
      var isHere = a.key === here;
      var wrap = doc.createElement("div");
      wrap.className = "item";
      var link = doc.createElement("a");
      link.className = "app";
      link.href = a.url;
      link.setAttribute("aria-label", name + (isHere ? " (this app)" : ""));
      if (isHere) link.setAttribute("aria-current", "page");
      link.appendChild(icon(doc, a.key));
      var txt = doc.createElement("span");
      txt.className = "txt";
      var b = text(doc, "b", "", name);
      if (isHere) b.appendChild(text(doc, "i", "", "Here"));
      txt.appendChild(b);
      if (tagOf(a.key)) txt.appendChild(text(doc, "small", "", tagOf(a.key)));
      link.appendChild(txt);
      if (withTip) {
        var tip = text(doc, "span", "tip", name);
        if (isHere) tip.appendChild(text(doc, "span", "here", "You're here"));
        link.appendChild(tip);
        link.addEventListener("mouseenter", function () {
          var r = link.getBoundingClientRect();
          tip.style.top = r.top + r.height / 2 + "px";
        });
        link.addEventListener("focus", function () {
          var r = link.getBoundingClientRect();
          tip.style.top = r.top + r.height / 2 + "px";
        });
      }
      wrap.appendChild(link);
      var nt = doc.createElement("a");
      nt.className = "nt";
      nt.href = a.url;
      nt.target = "_blank";
      nt.rel = "noopener";
      nt.title = "Open " + name + " in a new tab";
      nt.setAttribute("aria-label", "Open " + name + " in a new tab");
      nt.appendChild(svg(doc, NEW_TAB_ICON));
      wrap.appendChild(nt);
      return wrap;
    }

    function hint() {
      var p = doc.createElement("p");
      p.className = "hint";
      p.appendChild(doc.createTextNode("Click an app to go there, or its arrow to open it in a new tab. "));
      var k = doc.createElement("kbd");
      k.textContent = /Mac|iPhone|iPad/.test(win.navigator.platform || "") ? "\u2318 click" : "Ctrl click";
      p.appendChild(k);
      p.appendChild(doc.createTextNode(" works too."));
      return p;
    }

    // Wide screens: the rail. The button at the bottom opens it over the
    // page to show each app's name and what it is for.
    var rail = doc.createElement("nav");
    rail.className = "rail";
    rail.setAttribute("aria-label", "DocuRide apps");
    var list = doc.createElement("div");
    list.className = "list";
    apps.forEach(function (a) {
      list.appendChild(item(a, true));
    });
    rail.appendChild(list);
    if (apps.length) rail.appendChild(hint());
    function reportButton(before) {
      var b = doc.createElement("button");
      b.className = "rp";
      b.type = "button";
      b.setAttribute("aria-haspopup", "dialog");
      var i = doc.createElement("i");
      i.appendChild(svg(doc, REPORT_ICON));
      b.appendChild(i);
      b.appendChild(text(doc, "span", "", "Report a Problem"));
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        if (before) before();
        report();
      });
      return b;
    }
    rail.appendChild(reportButton());
    function meButton() {
      var b = doc.createElement("button");
      b.className = "me";
      b.type = "button";
      b.title = "Your initials: change them";
      b.setAttribute("aria-label", "Your initials, " + me.initials + ". Change them");
      b.appendChild(text(doc, "span", "ini", me.initials));
      var mt = doc.createElement("span");
      mt.className = "mt";
      mt.appendChild(text(doc, "b", "", "Your initials"));
      mt.appendChild(text(doc, "small", "", "Used in every DocuRide app. Change"));
      b.appendChild(mt);
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        me.edit();
      });
      return b;
    }
    if (me && me.initials) rail.appendChild(meButton());
    var toggle = doc.createElement("button");
    toggle.className = "toggle";
    toggle.type = "button";
    toggle.appendChild(svg(doc, OPEN_ICON));
    toggle.appendChild(text(doc, "span", "", "Close"));
    function setWide(wide, remember) {
      rail.classList.toggle("wide", wide);
      doc.documentElement.classList.toggle("docuride-switcher-wide", wide);
      if (remember) {
        try {
          doc.cookie = openCookie(wide, win.location.hostname, win.location.protocol === "https:");
        } catch (e) {
          /* fine: it just won't be remembered */
        }
      }
      toggle.setAttribute("aria-expanded", wide ? "true" : "false");
      toggle.setAttribute("aria-label", wide ? "Close the app list" : "Show app names");
      toggle.title = wide ? "" : "Show app names";
    }
    setWide(readOpen(doc.cookie), false);
    toggle.addEventListener("click", function () {
      setWide(!rail.classList.contains("wide"), true);
    });
    rail.appendChild(toggle);
    shadow.appendChild(rail);

    // Phones: a tab on the left edge that opens the list beside it.
    var hereLook = lookOf(here || "");
    var fab = doc.createElement("button");
    fab.className = "fab";
    fab.type = "button";
    fab.setAttribute("aria-label", "Switch DocuRide app");
    fab.setAttribute("aria-expanded", "false");
    fab.style.setProperty("--c1", hereLook.c1);
    fab.style.setProperty("--c2", hereLook.c2);
    fab.appendChild(svg(doc, DEFAULT_LOOK.icon));
    var sheet = doc.createElement("nav");
    sheet.className = "sheet";
    sheet.setAttribute("aria-label", "DocuRide apps");
    if (apps.length) sheet.appendChild(text(doc, "div", "head", "Your apps"));
    apps.forEach(function (a) {
      sheet.appendChild(item(a, false));
    });
    sheet.appendChild(reportButton(function () {
      setOpen(false);
    }));
    if (me && me.initials) sheet.appendChild(meButton());
    function setOpen(open) {
      sheet.classList.toggle("open", open);
      fab.setAttribute("aria-expanded", open ? "true" : "false");
    }
    fab.addEventListener("click", function (e) {
      e.stopPropagation();
      setOpen(!sheet.classList.contains("open"));
    });
    function onDocClick(e) {
      if (e.target !== host) setOpen(false);
    }
    function onKey(e) {
      if (e.key === "Escape") setOpen(false);
    }
    doc.addEventListener("click", onDocClick);
    doc.addEventListener("keydown", onKey);
    shadow.appendChild(sheet);
    shadow.appendChild(fab);

    doc.body.appendChild(host);
    doc.documentElement.classList.add("docuride-switcher-on");
    function unmount() {
      doc.removeEventListener("click", onDocClick);
      doc.removeEventListener("keydown", onKey);
      if (host.parentNode) host.parentNode.removeChild(host);
      doc.documentElement.classList.remove("docuride-switcher-on", "docuride-switcher-wide");
    }
    // Opened or closed in another app or tab: follow it.
    unmount.sync = function () {
      var open = readOpen(doc.cookie);
      if (open !== rail.classList.contains("wide")) setWide(open, false);
    };
    return unmount;
  }

  function readCache(win, user) {
    try {
      var c = JSON.parse(win.sessionStorage.getItem(CACHE_KEY) || "null");
      if (c && c.user === user && Date.now() - c.at < CACHE_MS && Array.isArray(c.apps)) return c.apps;
    } catch (e) {
      /* no cache: ask again */
    }
    return null;
  }

  function writeCache(win, user, apps) {
    try {
      win.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ user: user, at: Date.now(), apps: apps }));
    } catch (e) {
      /* fine without it */
    }
  }

  // ── initials ─────────────────────────────────────────────────────────

  function toBase64Url(textValue) {
    var bytes = new TextEncoder().encode(textValue);
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  /** The shared session cookie's attributes, as shared-session.ts writes them. */
  function sessionAttrs(win, maxAge) {
    var host = win.location.hostname.toLowerCase();
    var shared = host === "docuride.com" || /\.docuride\.com$/.test(host);
    return "; Path=/; Max-Age=" + maxAge + "; SameSite=Lax" + (shared ? "; Domain=docuride.com" : "") + (win.location.protocol === "https:" ? "; Secure" : "");
  }

  /** Writes the session back in the same numbered cookies, so every app sees the new initials at once. */
  function writeSessionText(win, textValue) {
    var data = toBase64Url(textValue);
    var parts = Math.ceil(data.length / 3500);
    if (parts > MAX_CHUNKS) return;
    for (var i = 0; i < MAX_CHUNKS; i++) {
      var name = SESSION_KEY + "." + i;
      if (i < parts) win.document.cookie = name + "=" + data.slice(i * 3500, (i + 1) * 3500) + sessionAttrs(win, 60 * 60 * 24 * 400);
      else if (win.document.cookie.indexOf(name + "=") !== -1) win.document.cookie = name + "=" + sessionAttrs(win, 0);
    }
  }

  /** After Auth answers with the person's fresh record: keep it in the shared session (tokens untouched). */
  function freshenSession(win, user) {
    var now = readSessionText(win.document.cookie);
    var next = now && sessionWithUser(now, user);
    if (next) writeSessionText(win, next);
  }

  function authFetch(win, method, token, body) {
    return win
      .fetch(SUPABASE_URL + "/auth/v1/user", {
        method: method,
        headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      })
      .then(function (r) {
        return r.ok ? r.json() : null;
      });
  }

  /**
   * "Confirm your initials": required (no way past but signing out) when the
   * person has none, or a change they can cancel from the rail.
   * Returns a function that closes it.
   */
  function askInitials(win, person, required, onSaved) {
    var doc = win.document;
    var host = doc.createElement("docuride-initials");
    var shadow = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var style = doc.createElement("style");
    style.textContent = ASK_STYLE;
    shadow.appendChild(style);
    var veil = doc.createElement("div");
    veil.className = "veil";
    var form = doc.createElement("form");
    form.className = "card";
    form.setAttribute("role", "dialog");
    form.setAttribute("aria-modal", "true");
    form.setAttribute("aria-labelledby", "t");
    var h = doc.createElement("h2");
    h.id = "t";
    h.appendChild(doc.createTextNode(required ? "Confirm your " : "Change your "));
    h.appendChild(text(doc, "span", "", "initials"));
    form.appendChild(h);
    form.appendChild(text(doc, "p", "", "DocuRide apps mark your work with them. Most people use three: first, middle and last."));
    var bad = text(doc, "div", "bad", "");
    bad.hidden = true;
    form.appendChild(bad);
    var label = text(doc, "label", "", "Your initials");
    var input = doc.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = INITIALS_MAX;
    input.setAttribute("autocapitalize", "characters");
    input.value = person.initials ? cleanInitials(person.initials) : suggestInitials(person.name, person.email);
    input.addEventListener("input", function () {
      var v = cleanInitials(input.value);
      if (input.value !== v) input.value = v;
      bad.hidden = true;
    });
    label.appendChild(input);
    form.appendChild(label);
    form.appendChild(text(doc, "p", "small", "2 to 4 letters. They're the same in every DocuRide app."));
    var go = text(doc, "button", "go", required ? "Continue" : "Save initials");
    go.type = "submit";
    form.appendChild(go);
    var alt = text(doc, "button", "alt", required ? "Not you? Sign out" : "Cancel");
    alt.type = "button";
    form.appendChild(alt);
    veil.appendChild(form);
    shadow.appendChild(veil);

    function close() {
      doc.removeEventListener("keydown", onKey, true);
      if (host.parentNode) host.parentNode.removeChild(host);
    }
    function onKey(e) {
      if (e.key === "Escape" && !required) close();
    }
    function fail(msg) {
      bad.textContent = msg;
      bad.hidden = false;
      go.disabled = false;
      go.textContent = required ? "Continue" : "Save initials";
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = cleanInitials(input.value);
      if (!validInitials(v)) return fail(v.length < 2 ? "Use at least 2 letters." : "Use 2 to 4 letters, A to Z.");
      var s = readSession(doc.cookie);
      if (!s || s.user !== person.id) return close();
      go.disabled = true;
      go.textContent = "Saving\u2026";
      authFetch(win, "PUT", s.token, { data: { initials: v } })
        .then(function (user) {
          if (!user || !user.user_metadata || user.user_metadata.initials !== v) return fail("Your initials weren't saved. Try again.");
          freshenSession(win, user);
          close();
          onSaved();
          // Pages that show initials (HQ's profile) re-read the session on this.
          try {
            win.dispatchEvent(new Event("docuride-initials"));
          } catch (e) {
            /* fine */
          }
        })
        .catch(function () {
          fail("Your initials weren't saved. Check your connection and try again.");
        });
    });
    alt.addEventListener("click", function () {
      if (!required) return close();
      // Signing out of one DocuRide app signs out of all: clear the shared session.
      for (var i = 0; i < MAX_CHUNKS; i++) doc.cookie = SESSION_KEY + "." + i + "=" + sessionAttrs(win, 0);
      close();
      win.location.reload();
    });
    doc.addEventListener("keydown", onKey, true);
    doc.body.appendChild(host);
    try {
      input.focus();
      input.select();
    } catch (e) {
      /* fine */
    }
    return close;
  }

  // ── report a problem ─────────────────────────────────────────────────

  function askProblems(win, token, body) {
    return win
      .fetch(SUPABASE_URL + "/functions/v1/hq-problems", {
        method: "POST",
        headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      .then(function (r) {
        return r
          .json()
          .catch(function () {
            return {};
          })
          .then(function (j) {
            return { ok: r.ok, body: j || {} };
          });
      });
  }

  /**
   * The form. draft: { what, stopped } typed earlier and not sent, kept when
   * the form is closed by Escape or a click outside. onClose runs once.
   * Returns a function that closes it.
   */
  function openReport(win, person, platform, draft, log, onClose) {
    var doc = win.document;
    var place = readPlace(win.DocuRidePlace, doc.title);
    var link = win.location.href; // where they were when they opened the form
    var back = doc.activeElement;
    var host = doc.createElement("docuride-report");
    var shadow = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    // Typing and clicking in the form is the form's alone: no app shortcut or click-away sees it.
    ["keydown", "keyup", "keypress", "input", "change", "click", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "focusin", "paste"].forEach(function (type) {
      host.addEventListener(type, function (e) {
        e.stopPropagation();
      });
    });
    var style = doc.createElement("style");
    style.textContent = REPORT_STYLE;
    shadow.appendChild(style);
    function el(tag, cls, parent) {
      var n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (parent) parent.appendChild(n);
      return n;
    }
    var veil = el("div", "veil", shadow);
    var form = el("form", "card", veil);
    form.noValidate = true;
    form.setAttribute("role", "dialog");
    form.setAttribute("aria-modal", "true");
    form.setAttribute("aria-labelledby", "t");
    var head = el("div", "head", form);
    head.appendChild(svg(doc, REPORT_ICON));
    var h = text(doc, "h2", "", "Report a Problem");
    h.id = "t";
    head.appendChild(h);
    var body = el("div", "body", form);

    var f1 = el("div", "f", body);
    var l1 = text(doc, "label", "lab", "What Happened?");
    l1.htmlFor = "what";
    f1.appendChild(l1);
    var what = el("textarea", "", f1);
    what.id = "what";
    what.maxLength = 4000;
    what.required = true;
    what.value = draft.what;
    what.addEventListener("input", function () {
      draft.what = what.value;
      fail("");
    });

    var f2 = el("fieldset", "f", body);
    f2.appendChild(text(doc, "legend", "lab", "Can You Keep Working?"));
    var two = el("div", "two", f2);
    [["Yes", false], ["No, I'm Stopped", true]].forEach(function (o) {
      var l = el("label", "opt", two);
      var i = el("input", "", l);
      i.type = "radio";
      i.name = "stopped";
      i.checked = draft.stopped === o[1];
      i.addEventListener("change", function () {
        if (i.checked) draft.stopped = o[1];
      });
      l.appendChild(doc.createTextNode(o[0]));
    });

    // The page didn't say which store: ask.
    var f3 = el("div", "f", body);
    var l3 = text(doc, "label", "lab", "Which Store?");
    l3.htmlFor = "store";
    f3.appendChild(l3);
    var pick = el("select", "", f3);
    pick.id = "store";
    f3.hidden = Boolean(place.store || place.storeId);

    var f4 = el("div", "", body);
    f4.appendChild(text(doc, "span", "lab", "Sent with Your Report"));
    var dl = el("dl", "", f4);
    function row(name, value) {
      var d = el("div", "", dl);
      d.appendChild(text(doc, "dt", "", name));
      d.appendChild(text(doc, "dd", "", value));
      return d;
    }
    row("From", person.name || person.email || "You");
    row("Platform", platform.name);
    var storeRow = row("Store", place.store);
    storeRow.hidden = !place.store;
    row("Page", place.page);
    // The screenshot: taken as the form opens, shown here, and theirs to leave out.
    var shot = el("div", "shot", f4);
    var picture = "";
    var wanted = true;
    var details = detailsOf(win, log);
    shot.textContent = "Taking a screenshot\u2026";
    function showShot(message) {
      shot.textContent = message || "";
      shot.style.minHeight = message ? "0" : "";
      if (message || !picture) return;
      var img = doc.createElement("img");
      img.alt = "Screenshot of this page";
      img.src = picture;
      var frame = el("span", "", shot);
      frame.appendChild(img);
      var side = el("div", "", shot);
      side.appendChild(doc.createTextNode("A screenshot of this page goes with it."));
      var drop = text(doc, "button", "", "Remove Screenshot");
      drop.type = "button";
      drop.addEventListener("click", function () {
        wanted = false;
        picture = "";
        showShot("No screenshot will be sent.");
        what.focus();
      });
      side.appendChild(drop);
    }
    function snap() {
      return takeScreenshot(win).then(
        function (p) {
          if (!wanted) return;
          picture = p;
          showShot();
        },
        function () {
          showShot("A screenshot couldn't be taken. Your report still sends.");
        }
      );
    }
    // After the form has been drawn, so it opens at once.
    var snapping = new Promise(function (resolve) {
      win.setTimeout(function () {
        snap().then(resolve, resolve);
      }, 60);
    });
    body.appendChild(text(doc, "p", "hint", reportHint(platform.key)));
    var bad = text(doc, "p", "bad", "");
    bad.setAttribute("role", "alert");
    bad.hidden = true;
    body.appendChild(bad);
    var acts = el("div", "acts", body);
    var no = text(doc, "button", "no", "Cancel");
    no.type = "button";
    acts.appendChild(no);
    var go = text(doc, "button", "go", "Send Report");
    go.type = "submit";
    acts.appendChild(go);

    function option(value, label) {
      var o = text(doc, "option", "", label);
      o.value = value;
      pick.appendChild(o);
    }
    function useStores(list) {
      pick.textContent = "";
      pick.disabled = false;
      if (list.length === 0) {
        f3.hidden = true; // nothing to choose from: send without one
      } else if (list.length === 1) {
        f3.hidden = true;
        place.store = list[0].name;
        place.storeId = list[0].id;
        storeRow.lastChild.textContent = place.store;
        storeRow.hidden = false;
      } else {
        option("", "Choose a Store");
        list.forEach(function (s) {
          option(s.id, s.name);
        });
        option("none", "Not About One Store");
      }
    }
    if (!f3.hidden) {
      option("", "Loading Stores\u2026");
      pick.disabled = true;
      var s0 = readSession(doc.cookie);
      (s0 ? askProblems(win, s0.token, { action: "stores", platform: platform.key }) : Promise.resolve({ ok: false }))
        .then(function (r) {
          useStores(r.ok && Array.isArray(r.body.stores) ? r.body.stores : []);
        })
        .catch(function () {
          useStores([]);
        });
    }

    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      if (host.parentNode) host.parentNode.removeChild(host);
      try {
        if (back && back.focus) back.focus();
      } catch (e) {
        /* fine */
      }
      onClose();
    }
    function fail(msg) {
      bad.textContent = msg;
      bad.hidden = !msg;
      if (msg && bad.scrollIntoView) bad.scrollIntoView({ block: "nearest" });
    }
    function sent() {
      draft.what = "";
      draft.stopped = false;
      body.textContent = "";
      var p = el("p", "sent", body);
      p.setAttribute("role", "status");
      p.appendChild(text(doc, "b", "", "Report Sent"));
      p.appendChild(doc.createTextNode("Thank you. You'll get an email when it's fixed."));
      var a = el("div", "acts", body);
      var done = text(doc, "button", "go", "Close");
      done.type = "button";
      done.addEventListener("click", close);
      a.appendChild(done);
      done.focus();
    }
    var sending = false;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (sending) return;
      if (!what.value.trim()) {
        fail("Tell us what happened.");
        what.focus();
        return;
      }
      if (!f3.hidden && !pick.disabled && !pick.value) {
        fail("Choose a store.");
        pick.focus();
        return;
      }
      var s = readSession(doc.cookie);
      if (!s || s.user !== person.id) return fail("You're signed out. Sign in, then send it again.");
      if (tokenExpired(s, Date.now())) return fail("Your sign-in is refreshing. Wait a few seconds, then send it again.");
      var picked = !f3.hidden && pick.value && pick.value !== "none" ? pick.value : "";
      sending = true;
      go.disabled = true;
      go.textContent = "Sending\u2026";
      fail("");
      // A screenshot still being taken gets a few seconds more; the report never waits on it for long.
      Promise.race([
        snapping,
        new Promise(function (resolve) {
          win.setTimeout(resolve, 5000);
        }),
      ])
        .then(function () {
          return askProblems(win, s.token, {
            action: "send",
            what: what.value,
            stopped: draft.stopped,
            platform: platform.key,
            store_id: place.storeId || picked,
            store: place.store,
            page: place.page,
            link: link,
            details: details,
            screenshot: picture,
          });
        })
        .then(function (r) {
          if (r.ok) return sent();
          fail(typeof r.body.error === "string" && r.body.error ? r.body.error : "Your report wasn't sent. Try again.");
        })
        .catch(function () {
          fail("Your report wasn't sent. Check your connection and try again.");
        })
        .then(function () {
          sending = false;
          go.disabled = false;
          go.textContent = "Send Report";
        });
    });
    no.addEventListener("click", function () {
      draft.what = "";
      draft.stopped = false;
      close();
    });
    veil.addEventListener("mousedown", function (e) {
      if (e.target === veil && !sending) close();
    });
    form.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !sending) {
        e.preventDefault();
        close();
      }
      if (e.key !== "Tab") return;
      // Tab stays inside the form.
      var all = [].slice.call(form.querySelectorAll("textarea,select,input,button")).filter(function (n) {
        return !n.disabled && n.getClientRects().length > 0 && (n.type !== "radio" || n.checked);
      });
      var at = all.indexOf(shadow.activeElement);
      if (e.shiftKey ? at <= 0 : at === all.length - 1) {
        e.preventDefault();
        all[e.shiftKey ? all.length - 1 : 0].focus();
      }
    });
    doc.body.appendChild(host);
    what.focus();
    return close;
  }

  function start(win) {
    var doc = win.document;
    var log = watchPage(win);
    var reporting = null; // { close, user } while Report a Problem is open
    var draft = { what: "", stopped: false, user: null };

    function report(apps) {
      var p = readPerson(doc.cookie);
      if (!p || reporting) return;
      if (draft.user !== p.id) draft = { what: "", stopped: false, user: p.id };
      var close = openReport(win, p, platformOf(apps, win.location.hostname), draft, log, function () {
        reporting = null;
      });
      reporting = { close: close, user: p.id };
    }

    var shownFor = null; // the person the rail is showing for, and their apps
    var unmount = null;
    var asking = null;
    var initialsFor = null; // the person whose initials this page has checked with Auth
    var dialog = null; // { close, required, user } while the initials dialog is open

    function editInitials() {
      var p = readPerson(doc.cookie);
      if (!p || dialog) return;
      var close = askInitials(win, p, false, function () {
        dialog = null;
        check();
      });
      dialog = { close: close, required: false, user: p.id };
    }

    /** Signed in with no initials: confirm them first, in every app (unless the page asks itself). */
    function checkInitials(s) {
      var p = readPerson(doc.cookie);
      if (dialog && (!p || p.id !== dialog.user || (dialog.required && p.initials))) {
        dialog.close();
        dialog = null;
      }
      if (!s || !p || p.initials || dialog) return;
      if (doc.querySelector('meta[name="docuride-initials"][content="page"]')) return;
      if (initialsFor === p.id || tokenExpired(s, Date.now())) return;
      initialsFor = p.id;
      // The cookie can be behind (an admin set them in HQ): ask Auth first.
      authFetch(win, "GET", s.token)
        .then(function (user) {
          if (!user) {
            initialsFor = null; // try again on the next look
            return;
          }
          var now = readPerson(doc.cookie);
          if (!now || now.id !== p.id) return;
          var kept = user.user_metadata && typeof user.user_metadata.initials === "string" ? user.user_metadata.initials.trim() : "";
          if (kept) {
            freshenSession(win, user);
            check();
            return;
          }
          if (dialog) return;
          var close = askInitials(win, now, true, function () {
            dialog = null;
            check();
          });
          dialog = { close: close, required: true, user: p.id };
        })
        .catch(function () {
          initialsFor = null;
        });
    }

    function show(user, apps) {
      var p = readPerson(doc.cookie);
      var initials = p && p.id === user ? p.initials : "";
      var sig = user + "|" + initials + "|" + JSON.stringify(apps);
      if (shownFor === sig) return;
      hide();
      unmount = mountInto(win, apps, { initials: initials, edit: editInitials }, function () {
        report(apps);
      });
      shownFor = sig;
    }

    function hide() {
      if (unmount) unmount();
      unmount = null;
      shownFor = null;
    }

    function check() {
      var s = readSession(doc.cookie);
      checkInitials(s);
      if (!s) {
        hide();
        try {
          win.sessionStorage.removeItem(CACHE_KEY);
        } catch (e) {
          /* fine */
        }
        return;
      }
      if (shownFor && shownFor.indexOf(s.user + "|") !== 0) hide(); // someone else signed in
      if (unmount) unmount.sync();
      var cached = readCache(win, s.user);
      if (cached) {
        show(s.user, cached);
        return;
      }
      if (asking === s.user || tokenExpired(s, Date.now())) return; // the app refreshes it; we look again shortly
      asking = s.user;
      win
        .fetch(SUPABASE_URL + "/rest/v1/rpc/my_apps", {
          method: "POST",
          headers: { apikey: PUBLISHABLE_KEY, Authorization: "Bearer " + s.token, "Content-Type": "application/json" },
          body: "{}",
        })
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (rows) {
          if (rows === null) return; // try again on the next look
          var apps = cleanApps(rows, win.location.hostname);
          writeCache(win, s.user, apps);
          var now = readSession(doc.cookie);
          if (now && now.user === s.user) show(s.user, apps);
        })
        .catch(function () {
          /* offline or blocked: no rail, nothing breaks */
        })
        .then(function () {
          asking = null;
        });
    }

    function ready() {
      check();
      win.setInterval(check, CHECK_MS);
      win.addEventListener("focus", check);
      doc.addEventListener("visibilitychange", function () {
        if (doc.visibilityState === "visible") check();
      });
    }

    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", ready);
    else ready();
  }

  var api = {
    readSession: readSession,
    tokenExpired: tokenExpired,
    tagOf: tagOf,
    readOpen: readOpen,
    openCookie: openCookie,
    cleanApps: cleanApps,
    currentKey: currentKey,
    platformOf: platformOf,
    readPlace: readPlace,
    reportHint: reportHint,
    scrub: scrub,
    bareUrl: bareUrl,
    actionOf: actionOf,
    watchPage: watchPage,
    coverNumbers: coverNumbers,
    isSecretField: isSecretField,
    shortName: shortName,
    lookOf: lookOf,
    readPerson: readPerson,
    cleanInitials: cleanInitials,
    validInitials: validInitials,
    suggestInitials: suggestInitials,
    sessionWithUser: sessionWithUser,
  };
  root.DocuRideSwitcher = api;

  if (typeof root.document !== "undefined" && root.document && root.location && !root.__docurideSwitcherStarted) {
    root.__docurideSwitcherStarted = true;
    var pageStyle = root.document.createElement("style");
    pageStyle.textContent = PAGE_STYLE;
    (root.document.head || root.document.documentElement).appendChild(pageStyle);
    start(root);
  }
})(typeof window !== "undefined" ? window : globalThis);
