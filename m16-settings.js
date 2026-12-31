/*! m16-settings.js - the madhwa16 settings gear: app language, text size (A- / A+) and
 * theme (Auto / Light / Dark), plus a one-time pointer to it for first-time visitors.
 *
 * SHARED FILE: keep it byte-identical in the daasoham, sripad-streams-catalog and
 * madhwa-reels repos (its master copy lives in madhwa16/hosting/shared/). All three
 * sections share one origin (madhwa16.com, and balaji4aws.github.io), so the choices
 * are stored once under m16_* keys and follow the reader from one section to another.
 *
 * Use:  M16Settings.init({
 *         mount:     element the gear is appended to (the banner's top-right corner),
 *         themeEl:   element that carries data-theme (default <html>),
 *         legacy:    { theme: "old-theme-key", lang: "old-lang-key", text: "old-text-key" },
 *         onLang:    function (lang) {...},   // re-render the page's own strings
 *         onTheme:   function (resolved) {...},  // optional, after data-theme changes
 *         note:      { en: "...", kn: "...", ... }  // optional line under Language
 *       });
 *       M16Settings.lang()   -> "en" | "kn" | "te" | "ta" | "hi"
 */
(function () {
  "use strict";
  var LANGS = [["en", "English"], ["kn", "\u0c95\u0ca8\u0ccd\u0ca8\u0ca1"], ["te", "\u0c24\u0c46\u0c32\u0c41\u0c17\u0c41"], ["ta", "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd"], ["hi", "\u0939\u093f\u0928\u094d\u0926\u0940"]];
  var CODES = LANGS.map(function (l) { return l[0]; });
  var SIZES = [0.9, 1, 1.1, 1.25, 1.4];
  var K = { lang: "m16_lang", text: "m16_text", theme: "m16_theme", tour: "m16_tour_settings" };
  var T = {
    en: { settings: "Settings", language: "Language", text: "Text size", theme: "Theme", auto: "Auto", light: "Light", dark: "Dark",
          close: "Close", smaller: "Smaller text", larger: "Larger text", tour: "Change the language, text size and light / dark theme here.", got: "Got it" },
    kn: { settings: "\u0cb8\u0cc6\u0c9f\u0ccd\u0c9f\u0cbf\u0c82\u0c97\u0ccd\u200c\u0c97\u0cb3\u0cc1", language: "\u0cad\u0cbe\u0cb7\u0cc6", text: "\u0c85\u0c95\u0ccd\u0cb7\u0cb0\u0ca6 \u0c97\u0cbe\u0ca4\u0ccd\u0cb0", theme: "\u0ca5\u0cc0\u0cae\u0ccd", auto: "\u0cb8\u0ccd\u0cb5\u0caf\u0c82", light: "\u0ca4\u0cbf\u0cb3\u0cbf", dark: "\u0c97\u0cbe\u0ca2",
          close: "\u0cae\u0cc1\u0c9a\u0ccd\u0c9a\u0cbf", smaller: "\u0c9a\u0cbf\u0c95\u0ccd\u0c95 \u0c85\u0c95\u0ccd\u0cb7\u0cb0", larger: "\u0ca6\u0cca\u0ca1\u0ccd\u0ca1 \u0c85\u0c95\u0ccd\u0cb7\u0cb0", tour: "\u0cad\u0cbe\u0cb7\u0cc6, \u0c85\u0c95\u0ccd\u0cb7\u0cb0\u0ca6 \u0c97\u0cbe\u0ca4\u0ccd\u0cb0 \u0cae\u0ca4\u0ccd\u0ca4\u0cc1 \u0ca4\u0cbf\u0cb3\u0cbf / \u0c97\u0cbe\u0ca2 \u0ca5\u0cc0\u0cae\u0ccd \u0c85\u0ca8\u0ccd\u0ca8\u0cc1 \u0c87\u0cb2\u0ccd\u0cb2\u0cbf \u0cac\u0ca6\u0cb2\u0cbe\u0caf\u0cbf\u0cb8\u0cbf.", got: "\u0cb8\u0cb0\u0cbf" },
    te: { settings: "\u0c38\u0c46\u0c1f\u0c4d\u0c1f\u0c3f\u0c02\u0c17\u0c4d\u200c\u0c32\u0c41", language: "\u0c2d\u0c3e\u0c37", text: "\u0c05\u0c15\u0c4d\u0c37\u0c30 \u0c2a\u0c30\u0c3f\u0c2e\u0c3e\u0c23\u0c02", theme: "\u0c25\u0c40\u0c2e\u0c4d", auto: "\u0c06\u0c1f\u0c4b", light: "\u0c32\u0c48\u0c1f\u0c4d", dark: "\u0c21\u0c3e\u0c30\u0c4d\u0c15\u0c4d",
          close: "\u0c2e\u0c42\u0c38\u0c3f\u0c35\u0c47\u0c2f\u0c3f", smaller: "\u0c1a\u0c3f\u0c28\u0c4d\u0c28 \u0c05\u0c15\u0c4d\u0c37\u0c30\u0c3e\u0c32\u0c41", larger: "\u0c2a\u0c46\u0c26\u0c4d\u0c26 \u0c05\u0c15\u0c4d\u0c37\u0c30\u0c3e\u0c32\u0c41", tour: "\u0c2d\u0c3e\u0c37, \u0c05\u0c15\u0c4d\u0c37\u0c30 \u0c2a\u0c30\u0c3f\u0c2e\u0c3e\u0c23\u0c02, \u0c32\u0c48\u0c1f\u0c4d / \u0c21\u0c3e\u0c30\u0c4d\u0c15\u0c4d \u0c25\u0c40\u0c2e\u0c4d\u200c\u0c28\u0c41 \u0c07\u0c15\u0c4d\u0c15\u0c21 \u0c2e\u0c3e\u0c30\u0c4d\u0c1a\u0c02\u0c21\u0c3f.", got: "\u0c38\u0c30\u0c47" },
    ta: { settings: "\u0b85\u0bae\u0bc8\u0baa\u0bcd\u0baa\u0bc1\u0b95\u0bb3\u0bcd", language: "\u0bae\u0bca\u0bb4\u0bbf", text: "\u0b8e\u0bb4\u0bc1\u0ba4\u0bcd\u0ba4\u0bc1 \u0b85\u0bb3\u0bb5\u0bc1", theme: "\u0ba4\u0bc0\u0bae\u0bcd", auto: "\u0ba4\u0bbe\u0ba9\u0bbf\u0baf\u0b99\u0bcd\u0b95\u0bbf", light: "\u0bb5\u0bc6\u0bb3\u0bbf\u0bb0\u0bcd", dark: "\u0b87\u0bb0\u0bc1\u0bb3\u0bcd",
          close: "\u0bae\u0bc2\u0b9f\u0bc1", smaller: "\u0b9a\u0bbf\u0bb1\u0bbf\u0baf \u0b8e\u0bb4\u0bc1\u0ba4\u0bcd\u0ba4\u0bc1", larger: "\u0baa\u0bc6\u0bb0\u0bbf\u0baf \u0b8e\u0bb4\u0bc1\u0ba4\u0bcd\u0ba4\u0bc1", tour: "\u0bae\u0bca\u0bb4\u0bbf, \u0b8e\u0bb4\u0bc1\u0ba4\u0bcd\u0ba4\u0bc1 \u0b85\u0bb3\u0bb5\u0bc1, \u0bb5\u0bc6\u0bb3\u0bbf\u0bb0\u0bcd / \u0b87\u0bb0\u0bc1\u0bb3\u0bcd \u0ba4\u0bc0\u0bae\u0bcd \u0b86\u0b95\u0bbf\u0baf\u0bb5\u0bb1\u0bcd\u0bb1\u0bc8 \u0b87\u0b99\u0bcd\u0b95\u0bc7 \u0bae\u0bbe\u0bb1\u0bcd\u0bb1\u0bb2\u0bbe\u0bae\u0bcd.", got: "\u0b9a\u0bb0\u0bbf" },
    hi: { settings: "\u0938\u0947\u091f\u093f\u0902\u0917\u094d\u0938", language: "\u092d\u093e\u0937\u093e", text: "\u0905\u0915\u094d\u0937\u0930\u094b\u0902 \u0915\u093e \u0906\u0915\u093e\u0930", theme: "\u0925\u0940\u092e", auto: "\u0911\u091f\u094b", light: "\u0932\u093e\u0907\u091f", dark: "\u0921\u093e\u0930\u094d\u0915",
          close: "\u092c\u0902\u0926 \u0915\u0930\u0947\u0902", smaller: "\u091b\u094b\u091f\u0947 \u0905\u0915\u094d\u0937\u0930", larger: "\u092c\u0921\u093c\u0947 \u0905\u0915\u094d\u0937\u0930", tour: "\u092d\u093e\u0937\u093e, \u0905\u0915\u094d\u0937\u0930\u094b\u0902 \u0915\u093e \u0906\u0915\u093e\u0930 \u0914\u0930 \u0932\u093e\u0907\u091f / \u0921\u093e\u0930\u094d\u0915 \u0925\u0940\u092e \u092f\u0939\u093e\u0901 \u092c\u0926\u0932\u0947\u0902\u0964", got: "\u0920\u0940\u0915 \u0939\u0948" }
  };
  var GEAR = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.6l-2-3.5a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.6a.5.5 0 0 0-.5-.5h-4a.5.5 0 0 0-.5.4l-.4 2.7a7.3 7.3 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.5a.5.5 0 0 0 .1.6L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.6l2 3.5c.1.2.4.3.6.2l2.5-1c.5.4 1.1.7 1.7 1l.4 2.6c0 .3.2.5.5.5h4c.3 0 .5-.2.5-.4l.4-2.7c.6-.3 1.2-.6 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.5a.5.5 0 0 0-.1-.6L19.4 13zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>';
  var CSS =
    ".m16-set{position:relative;display:inline-flex}" +
    ".m16-gear{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:8px;border:1px solid rgba(255,255,255,.4);" +
      "background:rgba(0,0,0,.25);color:#fff;font:inherit;font-size:13px;line-height:1;cursor:pointer;white-space:nowrap}" +
    ".m16-gear:hover{background:rgba(0,0,0,.36)}.m16-gear:focus-visible{outline:2px solid #fff;outline-offset:2px}" +
    ".m16-gear.m16-pulse{animation:m16p 1.6s ease-out 3}@keyframes m16p{0%{box-shadow:0 0 0 0 rgba(255,255,255,.7)}100%{box-shadow:0 0 0 12px rgba(255,255,255,0)}}" +
    ".m16-pop{position:absolute;top:calc(100% + 8px);right:0;z-index:1000;width:350px;max-width:calc(100vw - 24px);box-sizing:border-box;" +
      "border-radius:12px;padding:14px;box-shadow:0 10px 30px rgba(0,0,0,.28);text-align:left;font-size:14px;line-height:1.4}" +
    ".m16-pop[hidden],.m16-tip[hidden],.m16-back[hidden]{display:none}" +
    ".m16-l{--b:#fff;--i:#2b2420;--m:#5a4d43;--ln:#e7ddd0;--f:#958473;--a:#b8541f;--ai:#fff}" +
    ".m16-d{--b:#241d17;--i:#efe6da;--m:#bfb1a1;--ln:#3a3027;--f:#75685b;--a:#e8822f;--ai:#1b140e}" +
    ".m16-pop{background:var(--b);color:var(--i);border:1px solid var(--ln)}" +
    ".m16-hd{display:flex;align-items:center;justify-content:space-between;margin:0 0 10px}" +
    ".m16-hd b{font-size:15px}" +
    ".m16-x{border:1px solid var(--ln);background:transparent;color:var(--i);border-radius:8px;width:32px;height:32px;font-size:16px;cursor:pointer}" +
    ".m16-sec{margin:12px 0 0}.m16-lab{display:block;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--m);margin:0 0 6px}" +
    ".m16-row{display:flex;flex-wrap:wrap;gap:6px}" +
    ".m16-o{min-height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--f);background:transparent;color:var(--i);font:inherit;font-size:14px;cursor:pointer}" +
    ".m16-o[aria-pressed=true],.m16-o[aria-checked=true]{background:var(--a);border-color:var(--a);color:var(--ai);font-weight:600}" +
    ".m16-o:focus-visible,.m16-x:focus-visible,.m16-ok:focus-visible{outline:2px solid var(--a);outline-offset:2px}" +
    ".m16-o:disabled{opacity:.4;cursor:default}" +
    ".m16-size{display:flex;align-items:center;gap:8px}.m16-size .m16-o{min-width:48px;font-weight:700}.m16-pct{min-width:48px;text-align:center;color:var(--m)}" +
    ".m16-note{font-size:12px;color:var(--m);margin:6px 0 0}" +
    ".m16-tip{position:absolute;top:calc(100% + 12px);right:0;z-index:1001;width:250px;max-width:calc(100vw - 24px);box-sizing:border-box;" +
      "background:#2b2420;color:#fff;border-radius:10px;padding:12px 14px;font-size:14px;line-height:1.4;text-align:left;box-shadow:0 8px 24px rgba(0,0,0,.3)}" +
    ".m16-tip:before{content:'';position:absolute;top:-7px;right:18px;border:7px solid transparent;border-top:0;border-bottom-color:#2b2420}" +
    ".m16-ok{margin-top:10px;min-height:34px;padding:0 14px;border-radius:8px;border:0;background:#e8822f;color:#1b140e;font:inherit;font-weight:700;cursor:pointer}" +
    ".m16-back{position:fixed;inset:0;z-index:999;background:rgba(0,0,0,.35)}" +
    "@media (max-width:600px){.m16-gear .m16-gl{display:none}.m16-gear{width:40px;height:40px;padding:0;justify-content:center}" +
      ".m16-gear svg{width:20px;height:20px}" +
      ".m16-pop{position:fixed;top:auto;left:0;right:0;bottom:0;width:auto;max-width:none;border-radius:16px 16px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom))}" +
      ".m16-o{min-height:44px}.m16-x{width:44px;height:44px}}" +
    "@media (prefers-reduced-motion:reduce){.m16-gear.m16-pulse{animation:none}}";

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  var opts = {}, state = {}, el = {}, mq = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;

  function pickLang() {
    var l = get(K.lang) || (opts.legacy && opts.legacy.lang && get(opts.legacy.lang));
    if (CODES.indexOf(l) >= 0) return l;
    var nav = (navigator.language || "").slice(0, 2);
    return CODES.indexOf(nav) >= 0 ? nav : "en";
  }
  function pickTheme() {
    var t = get(K.theme) || (opts.legacy && opts.legacy.theme && get(opts.legacy.theme));
    return t === "light" || t === "dark" ? t : "auto";
  }
  function pickText() {
    var v = parseFloat(get(K.text));
    if (!(v > 0) && opts.legacy && opts.legacy.text) {          // Reels stored an index: 0..3 = 1, 1.15, 1.3, 0.9
      var i = +get(opts.legacy.text); v = [1, 1.15, 1.3, 0.9][i] || 1;
    }
    var best = 1; SIZES.forEach(function (s) { if (Math.abs(s - v) < Math.abs(best - v)) best = s; });
    return best;
  }
  function resolved() { return state.theme === "auto" ? (mq && mq.matches ? "dark" : "light") : state.theme; }
  function tx() { return T[state.lang] || T.en; }

  function applyTheme() {
    var r = resolved();
    (opts.themeEl || document.documentElement).setAttribute("data-theme", r);
    if (el.pop) el.pop.className = "m16-pop " + (r === "dark" ? "m16-d" : "m16-l");
    if (opts.onTheme) opts.onTheme(r, state.theme);
  }
  function applyText() {
    document.documentElement.style.zoom = state.text === 1 ? "" : String(state.text);
  }
  function applyLang(notify) {
    document.documentElement.lang = state.lang;
    if (el.gear) {
      el.gear.setAttribute("aria-label", tx().settings);
      el.gl.textContent = tx().settings;
    }
    render();
    if (notify && opts.onLang) opts.onLang(state.lang);
  }

  function btn(cls, text, attrs) {
    var b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text;
    for (var k in attrs) b.setAttribute(k, attrs[k]);
    return b;
  }
  function render() {
    if (!el.pop) return;
    var x = tx(), p = el.pop; p.innerHTML = "";
    p.setAttribute("aria-label", x.settings);
    var hd = document.createElement("div"); hd.className = "m16-hd";
    var h = document.createElement("b"); h.textContent = x.settings; hd.appendChild(h);
    var close = btn("m16-x", "\u2715", { "aria-label": x.close }); close.onclick = function () { toggle(false); };
    hd.appendChild(close); p.appendChild(hd);

    function section(label, node) {
      var s = document.createElement("div"); s.className = "m16-sec";
      var l = document.createElement("span"); l.className = "m16-lab"; l.textContent = label;
      s.appendChild(l); s.appendChild(node); p.appendChild(s); return s;
    }
    var lr = document.createElement("div"); lr.className = "m16-row"; lr.setAttribute("role", "radiogroup"); lr.setAttribute("aria-label", x.language);
    LANGS.forEach(function (l) {
      var b = btn("m16-o", l[1], { role: "radio", "aria-checked": String(state.lang === l[0]), lang: l[0] });
      b.onclick = function () { set("lang", l[0]); };
      lr.appendChild(b);
    });
    var ls = section(x.language, lr);
    var note = opts.note && (opts.note[state.lang] || opts.note.en);
    if (note) { var n = document.createElement("p"); n.className = "m16-note"; n.textContent = note; ls.appendChild(n); }

    var sz = document.createElement("div"); sz.className = "m16-size";
    var i = SIZES.indexOf(state.text);
    var minus = btn("m16-o", "A\u2212", { "aria-label": x.smaller }); minus.disabled = i <= 0;
    var pct = document.createElement("span"); pct.className = "m16-pct"; pct.textContent = Math.round(state.text * 100) + "%";
    pct.setAttribute("aria-live", "polite");
    var plus = btn("m16-o", "A+", { "aria-label": x.larger }); plus.disabled = i >= SIZES.length - 1;
    minus.onclick = function () { set("text", SIZES[Math.max(0, i - 1)]); };
    plus.onclick = function () { set("text", SIZES[Math.min(SIZES.length - 1, i + 1)]); };
    sz.appendChild(minus); sz.appendChild(pct); sz.appendChild(plus);
    section(x.text, sz);

    var tr = document.createElement("div"); tr.className = "m16-row"; tr.setAttribute("role", "radiogroup"); tr.setAttribute("aria-label", x.theme);
    [["auto", "\u25d0 " + x.auto], ["light", "\u2600 " + x.light], ["dark", "\u263e " + x.dark]].forEach(function (o) {
      var b = btn("m16-o", o[1], { role: "radio", "aria-checked": String(state.theme === o[0]) });
      b.onclick = function () { set("theme", o[0]); };
      tr.appendChild(b);
    });
    section(x.theme, tr);
  }

  function set(what, v) {
    state[what] = v;
    if (what === "lang") { put(K.lang, v); if (opts.legacy && opts.legacy.lang) put(opts.legacy.lang, v); applyLang(true); }
    if (what === "theme") { put(K.theme, v); if (opts.legacy && opts.legacy.theme) put(opts.legacy.theme, v); applyTheme(); render(); }
    if (what === "text") { put(K.text, String(v)); applyText(); render(); }
    var f = el.pop && el.pop.querySelector(what === "text" ? ".m16-size .m16-o:not(:disabled)" : '[aria-checked="true"]');
    if (f && el.pop.contains(document.activeElement) === false) f.focus();
  }

  function toggle(open) {
    if (open === undefined) open = el.pop.hidden;
    el.pop.hidden = !open; el.back.hidden = !open || !small();
    el.gear.setAttribute("aria-expanded", String(open));
    if (open) {
      hideTip(true); render();
      var f = el.pop.querySelector('[aria-checked="true"]'); if (f) f.focus();
    } else if (el.pop.contains(document.activeElement) || document.activeElement === document.body) {
      el.gear.focus();
    }
  }
  function small() { return window.matchMedia && matchMedia("(max-width:600px)").matches; }

  function showTip() {
    if (get(K.tour) || !el.gear || !el.gear.offsetParent) return;
    var x = tx(), t = el.tip; t.innerHTML = "";
    var p = document.createElement("div"); p.textContent = x.tour; t.appendChild(p);
    var ok = btn("m16-ok", x.got, {}); ok.onclick = function () { hideTip(true); el.gear.focus(); };
    t.appendChild(ok); t.hidden = false;
    el.gear.classList.add("m16-pulse");
  }
  function hideTip(remember) {
    if (el.tip) el.tip.hidden = true;
    if (el.gear) el.gear.classList.remove("m16-pulse");
    if (remember) put(K.tour, "1");
  }

  function init(o) {
    opts = o || {};
    state.lang = pickLang(); state.theme = pickTheme(); state.text = pickText();
    if (!document.getElementById("m16-set-css")) {
      var st = document.createElement("style"); st.id = "m16-set-css"; st.textContent = CSS; document.head.appendChild(st);
    }
    var wrap = document.createElement("span"); wrap.className = "m16-set";
    el.gear = document.createElement("button"); el.gear.type = "button"; el.gear.className = "m16-gear";
    el.gear.setAttribute("aria-haspopup", "dialog"); el.gear.setAttribute("aria-expanded", "false");
    el.gear.innerHTML = GEAR + '<span class="m16-gl"></span>'; el.gl = el.gear.querySelector(".m16-gl");
    el.pop = document.createElement("div"); el.pop.setAttribute("role", "dialog"); el.pop.hidden = true;
    el.tip = document.createElement("div"); el.tip.className = "m16-tip"; el.tip.setAttribute("role", "status"); el.tip.hidden = true;
    el.back = document.createElement("div"); el.back.className = "m16-back"; el.back.hidden = true;
    el.back.onclick = function () { toggle(false); };
    // The backdrop lives inside the same container as the panel, so it always sits under the panel
    // whatever stacking context the page gives the gear's mount.
    wrap.appendChild(el.back); wrap.appendChild(el.gear); wrap.appendChild(el.pop); wrap.appendChild(el.tip);
    (opts.mount || document.body).appendChild(wrap);
    el.gear.onclick = function () { toggle(); };
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (!el.pop.hidden) toggle(false); hideTip(true); } });
    document.addEventListener("click", function (e) {
      // A click on a panel button re-renders the panel, so its target may already be detached.
      if (!el.pop.hidden && e.target.isConnected && !wrap.contains(e.target) && e.target !== el.back) toggle(false);
    });
    if (mq) {
      var f = function () { if (state.theme === "auto") applyTheme(); };
      if (mq.addEventListener) mq.addEventListener("change", f); else if (mq.addListener) mq.addListener(f);
    }
    applyTheme(); applyText(); applyLang(false);
    setTimeout(showTip, 900);
    return api;
  }
  var api = {
    init: init,
    lang: function () { return state.lang || pickLang(); },
    theme: function () { return state.theme; },
    open: function () { toggle(true); },
    setLang: function (l) { if (CODES.indexOf(l) >= 0) set("lang", l); },
    LANGS: LANGS
  };
  window.M16Settings = api;
})();
