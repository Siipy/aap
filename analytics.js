/* Visitor statistics, without cookies.
   Shared by endmarginalpricing.org, federalise.eu, ascotphotography.uk and dylanalcoy.com;
   keep the copies in all four repos identical. Data goes to the campaign Supabase project
   (supabase/analytics.sql in the emp repo), and the dashboard is endmarginalpricing.org/admin/analytics.html.

   Stores nothing on the visitor's device (no cookies, no localStorage) and sends no IP address
   of its own: the database hashes IP + browser with a salt that changes daily.

   What it records
   • each page view: address (no query string), title, external referrer, utm_* tags, screen width, language
   • how long the page was actually on screen, and how far down it was scrolled
   • clicks on outbound links, email/phone links and downloads, and form submissions
   • anything marked up with data-track="Event name" (extra data-track-* attributes become details)
   • custom events from site code: window.track("Sign-up", { campaign: "x" }, true)   // true = a conversion */
(function () {
  "use strict";
  var API = "https://qcpxvlskszgglzvrxdsz.supabase.co/rest/v1/rpc/";
  var KEY = "sb_publishable_c_IO9XLUwarIbm6wv7-x6Q_3uy0go5g";   // public by design: can only call track_*
  var SITES = /(^|\.)(endmarginalpricing\.org|federalise\.eu|ascotphotography\.uk|dylanalcoy\.com)$/;

  var host = location.hostname.replace(/^www\./, "");
  var off = !SITES.test(host) || location.protocol !== "https:" || navigator.webdriver ||
    /^\/admin(\/|$)/.test(location.pathname) || /(^|[?&])notrack(=|&|$)/.test(location.search);
  var noop = function () {};
  if (off) { window.track = noop; return; }

  var viewId = null, pending = [], failed = false;
  var visibleMs = 0, visibleSince = null, maxScroll = 0, lastSent = "";

  function post(fn, body, keepalive) {
    try {
      return fetch(API + fn, {
        method: "POST", credentials: "omit", keepalive: !!keepalive,
        headers: { apikey: KEY, "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
    } catch (_) { return Promise.reject(); }
  }

  function cleanPath(p) { return (p || "/").replace(/\/index\.html?$/, "/") || "/"; }

  // ── Page view ──────────────────────────────────────────────────────────────
  function pageview() {
    viewId = null; failed = false; visibleMs = 0; maxScroll = 0; lastSent = "";
    visibleSince = document.visibilityState === "visible" ? Date.now() : null;
    var q = new URLSearchParams(location.search), ref = "";
    try {
      var r = document.referrer && new URL(document.referrer);
      if (r && r.hostname.replace(/^www\./, "") !== host) ref = r.protocol + "//" + r.hostname + r.pathname;
    } catch (_) {}
    var body = {
      site: host,
      path: cleanPath(location.pathname),
      title: document.title,
      referrer: ref,
      utm_source: q.get("utm_source") || q.get("ref") || q.get("source") || "",
      utm_medium: q.get("utm_medium") || "",
      utm_campaign: q.get("utm_campaign") || "",
      utm_content: q.get("utm_content") || "",
      utm_term: q.get("utm_term") || "",
      lang: navigator.language || "",
      screen: String(screen.width || ""),
      touch: navigator.maxTouchPoints > 1 ? "1" : "0"
    };
    if (!body.utm_source && q.get("fbclid")) body.utm_source = "facebook";
    if (!body.utm_source && q.get("gclid")) { body.utm_source = "google"; body.utm_medium = body.utm_medium || "cpc"; }
    post("track_view", { p: body })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (id) { viewId = id || null; failed = !viewId; flush(); })
      .catch(function () { failed = true; pending = []; });
  }

  // ── Time on page and scroll depth ─────────────────────────────────────────
  function seconds() {
    return Math.round((visibleMs + (visibleSince ? Date.now() - visibleSince : 0)) / 1000);
  }
  function measureScroll() {
    var d = document.documentElement, b = document.body;
    var h = Math.max(d.scrollHeight, b ? b.scrollHeight : 0);
    var seen = (window.scrollY || d.scrollTop || 0) + window.innerHeight;
    var pct = h > 0 ? Math.min(100, Math.round(seen / h * 100)) : 100;
    if (pct > maxScroll) maxScroll = pct;
  }
  function ping(keepalive) {
    if (!viewId) return;
    measureScroll();
    var s = seconds(), key = s + ":" + maxScroll;
    if (key === lastSent) return;
    lastSent = key;
    post("track_ping", { p_id: viewId, p_seconds: s, p_scroll: maxScroll }, keepalive).catch(noop);
  }

  var ticking = false;
  window.addEventListener("scroll", function () {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () { ticking = false; measureScroll(); });
  }, { passive: true });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") {
      if (visibleSince) { visibleMs += Date.now() - visibleSince; visibleSince = null; }
      ping(true);
    } else if (!visibleSince) {
      visibleSince = Date.now();
    }
  });
  window.addEventListener("pagehide", function () { ping(true); });
  // back/forward cache: a page shown again counts as a new view
  window.addEventListener("pageshow", function (e) { if (e.persisted) pageview(); });
  // heartbeat while the page is open, so time is kept even if the tab is killed; stops after 30 min
  setInterval(function () {
    if (document.visibilityState === "visible" && seconds() < 1800) ping(false);
  }, 15000);

  // ── Events ────────────────────────────────────────────────────────────────
  function flush() {
    if (failed) { pending = []; return; }
    if (!viewId) return;
    while (pending.length) {
      var e = pending.shift();
      post("track_event", { p_id: viewId, p_name: e[0], p_props: e[1], p_goal: e[2] }, true).catch(noop);
    }
  }
  window.track = function (name, props, goal) {
    if (!name) return;
    var clean = null;
    if (props && typeof props === "object") {
      clean = {};
      for (var k in props) if (Object.prototype.hasOwnProperty.call(props, k) && props[k] != null && props[k] !== "") clean[k] = String(props[k]).slice(0, 200);
    }
    pending.push([String(name).slice(0, 60), clean, !!goal]);
    flush();
  };

  function dataProps(el) {
    var out = {}, any = false;
    for (var i = 0; i < el.attributes.length; i++) {
      var a = el.attributes[i];
      if (a.name.indexOf("data-track-") === 0 && a.name !== "data-track-goal" && a.value) {
        out[a.name.slice(11).replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); })] = a.value; any = true;
      }
    }
    return any ? out : null;
  }
  var FILES = /\.(pdf|zip|docx?|xlsx?|pptx?|csv|jpe?g|png|gif|webp|mp4|mov|mp3|wav)$/i;

  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest ? e.target.closest("[data-track], a[href]") : null;
    if (!el) return;
    if (el.hasAttribute("data-track")) {
      window.track(el.getAttribute("data-track"), dataProps(el), el.hasAttribute("data-track-goal"));
      return;
    }
    var url;
    try { url = new URL(el.getAttribute("href"), location.href); } catch (_) { return; }
    if (url.protocol === "mailto:") window.track("Email link", { to: url.pathname.split("?")[0] });
    else if (url.protocol === "tel:") window.track("Phone link");
    else if (/^https?:$/.test(url.protocol) && url.hostname.replace(/^www\./, "") !== host) window.track("Outbound link", { url: url.hostname + url.pathname });
    else if (FILES.test(url.pathname)) window.track("File download", { file: url.pathname });
  }, true);

  document.addEventListener("submit", function (e) {
    var f = e.target;
    if (!f || f.tagName !== "FORM") return;
    var name = f.getAttribute("data-track-form") || f.id || f.getAttribute("name") || (f.className && String(f.className).split(" ")[0]) || "form";
    window.track("Form submitted", { form: name });
  }, true);

  pageview();
})();
