// Study Buddy window: routing, shared state and the small UI helpers every view uses.
import { renderHome } from "./views/home.js";
import { renderCourse } from "./views/course.js";
import { renderSettings } from "./views/settings.js";

export const act = (name, payload) => window.sb.act(name, payload);
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const plural = (n, w, p) => `${n} ${n === 1 ? w : p || w + "s"}`;

export const state = { settings: {}, hasKey: false, provider: "", courses: [], route: [] };

// ------------------------------------------------------------------ markdown (escaped first, so it's safe)
export function md(text, { cites = true } = {}) {
  const lines = esc(text).split("\n");
  let out = "", list = null, para = [];
  const inline = (s) => {
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    if (cites) s = s.replace(/\[S(\d+)\]/g, (_m, n) => `<button class="cite" data-cite="${n}" title="Show source S${n}">S${n}</button>`);
    return s;
  };
  const flushP = () => { if (para.length) { out += `<p>${inline(para.join(" "))}</p>`; para = []; } };
  const flushL = () => { if (list) { out += `<${list.t}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.t}>`; list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushP(); flushL(); continue; }
    if ((m = line.match(/^#{1,4}\s+(.*)/))) { flushP(); flushL(); out += `<h4>${inline(m[1])}</h4>`; continue; }
    if ((m = line.match(/^\s*[-•*]\s+(.*)/))) { flushP(); if (!list || list.t !== "ul") { flushL(); list = { t: "ul", items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flushP(); if (!list || list.t !== "ol") { flushL(); list = { t: "ol", items: [] }; } list.items.push(m[1]); continue; }
    flushL(); para.push(line);
  }
  flushP(); flushL();
  return `<div class="md">${out}</div>`;
}

// ------------------------------------------------------------------ toasts, modals, confirm
export function toast(msg, { undo, bad, ms = 4500 } = {}) {
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : "");
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Undo</button>' : ""}`;
  $("#toasts").append(t);
  const kill = () => t.remove();
  if (undo) $("button", t).onclick = () => { undo(); kill(); };
  setTimeout(kill, undo ? 7000 : ms);
}

export function modal(htmlStr, { onOpen, wide } = {}) {
  const root = $("#modal-root");
  const prev = document.activeElement;
  root.innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true" style="${wide ? "width:min(760px,100%)" : ""}">${htmlStr}</div></div>`;
  const back = $(".modal-back", root), box = $(".modal", root);
  const close = () => { root.innerHTML = ""; document.removeEventListener("keydown", onKey, true); if (prev && prev.focus) prev.focus(); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (e.key === "Tab") { // keep focus inside the dialog
      const f = $$("button, input, textarea, select, a[href]", box).filter((x) => !x.disabled);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  document.addEventListener("keydown", onKey, true);
  back.addEventListener("mousedown", (e) => { if (e.target === back) close(); });
  $$("[data-close]", box).forEach((b) => (b.onclick = close));
  if (onOpen) onOpen(box, close);
  const first = $("[autofocus]", box) || $("input, textarea, button", box);
  if (first) first.focus();
  return close;
}

export function confirmDialog({ title, body, ok = "Delete", danger = true }) {
  return new Promise((resolve) => {
    modal(`<h2>${esc(title)}</h2><p class="muted">${esc(body)}</p>
      <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? "accent" : "primary"}" id="ok" style="${danger ? "background:var(--bad)" : ""}">${esc(ok)}</button></div>`,
    { onOpen: (box, close) => { let done = false; $("#ok", box).onclick = () => { done = true; close(); resolve(true); }; const obs = new MutationObserver(() => { if (!document.body.contains(box)) { obs.disconnect(); if (!done) resolve(false); } }); obs.observe($("#modal-root"), { childList: true }); } });
  });
}

// ------------------------------------------------------------------ AI jobs with visible progress and cancel
let jobN = 0;
export async function runJob(el, { label, hint, action, payload }) {
  const jobId = `j${++jobN}`;
  const original = el.innerHTML;
  el.innerHTML = `<div class="working" role="status"><div class="spinner" aria-hidden="true"></div><div style="flex:1"><b>${esc(label)}</b>${hint ? `<div class="small muted">${esc(hint)}</div>` : ""}<div class="small muted tnum" data-elapsed></div></div><button class="btn small ghost" data-cancel>Cancel</button></div>`;
  const started = Date.now();
  const tick = setInterval(() => { const s = Math.round((Date.now() - started) / 1000); const e = $("[data-elapsed]", el); if (e && s >= 5) e.textContent = `${s}s`; }, 1000);
  $("[data-cancel]", el).onclick = () => act("cancel", jobId);
  try {
    const r = await act(action, { ...payload, jobId });
    if (!r.ok) {
      el.innerHTML = original;
      if (r.error !== "Cancelled.") toast(r.error, { bad: true, ms: 7000 });
      if (/AI key/.test(r.error)) location.hash = "#/settings";
      return null;
    }
    return r.value;
  } finally { clearInterval(tick); }
}

export function needKeyCallout() {
  return state.hasKey ? "" : `<div class="callout warn"><span class="ico">🔑</span><div><b>Add your AI key to use this.</b><div class="small">Study Buddy uses your own Claude, ChatGPT or Gemini key. Your material is only sent to that AI.</div><a class="btn small primary" style="margin-top:8px" href="#/settings">Open Settings</a></div></div>`;
}

// ------------------------------------------------------------------ source drawer
export async function showSource(courseId, n) {
  const p = await act("passage", { courseId, n: Number(n) });
  const d = $("#drawer");
  d.hidden = false;
  if (!p) { d.innerHTML = `<div class="row spread"><span class="eyebrow">Source S${esc(n)}</span><button class="icon-btn" data-x aria-label="Close source">✕</button></div><p class="muted">This passage was removed with its file.</p>`; }
  else {
    d.innerHTML = `<div class="row spread"><span class="eyebrow">Source S${p.n}</span><button class="icon-btn" data-x aria-label="Close source">✕</button></div>
      <h3 style="margin-top:6px">${esc(p.file)}</h3><div class="muted small">${esc(p.label)}${p.kind === "exam" ? " · past exam" : ""}</div>
      <div class="passage">${esc(p.text)}</div>
      ${p.exists ? `<button class="btn small ghost" data-open>${p.ext === ".pdf" ? `Open PDF at page ${p.loc}` : "Open original file"}</button>` : ""}`;
    const o = $("[data-open]", d); if (o) o.onclick = () => act("openOriginal", { mid: p.mid, loc: p.loc });
  }
  $("[data-x]", d).onclick = () => { d.hidden = true; };
  $("[data-x]", d).focus();
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal-root").innerHTML && !$("#drawer").hidden) $("#drawer").hidden = true; });

// Clicking any [data-cite] opens that passage.
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-cite]");
  if (c && state.route[0] === "course") { e.preventDefault(); showSource(state.route[1], c.dataset.cite); }
});

// Small tooltip for charts: any element with data-tip.
const tipEl = document.createElement("div"); tipEl.className = "tip"; tipEl.hidden = true; document.body.append(tipEl);
document.addEventListener("mouseover", (e) => { const t = e.target.closest && e.target.closest("[data-tip]"); if (!t) { tipEl.hidden = true; return; } const r = t.getBoundingClientRect(); tipEl.textContent = t.dataset.tip; tipEl.style.left = r.left + r.width / 2 + "px"; tipEl.style.top = r.top + "px"; tipEl.hidden = false; });

// ------------------------------------------------------------------ theme
export function applyTheme() {
  const s = state.settings;
  if (s.theme === "light" || s.theme === "dark") document.documentElement.dataset.theme = s.theme; else delete document.documentElement.dataset.theme;
  document.documentElement.classList.toggle("reduce-motion", !!s.reduceMotion);
}

// ------------------------------------------------------------------ sidebar
export async function refreshSidebar() {
  state.courses = await act("courses");
  const st = await act("stats");
  const due = Object.fromEntries(st.courses.map((c) => [c.id, c.due]));
  $("#course-nav").innerHTML = state.courses.length
    ? state.courses.map((c) => `<a href="#/course/${c.id}" class="nav-item" data-course="${c.id}"><span class="dot" style="--c:var(--${c.color})"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name)}</span>${due[c.id] ? `<span class="badge" title="${due[c.id]} flashcards due">${due[c.id]}</span>` : ""}</a>`).join("")
    : `<div class="small muted" style="padding:4px 10px">No courses yet</div>`;
  $("#key-status").innerHTML = state.hasKey ? `AI: <span class="ok">${esc(state.provider)} connected</span>` : `<a href="#/settings">Add an AI key</a> to unlock the study tools`;
  markNav();
}
function markNav() {
  $$(".nav-item").forEach((a) => a.removeAttribute("aria-current"));
  const r = state.route;
  const sel = r[0] === "course" ? `[data-course="${r[1]}"]` : r[0] === "settings" ? '[data-nav="settings"]' : '[data-nav="home"]';
  const el = $(sel); if (el) el.setAttribute("aria-current", "page");
}

export function newCourseDialog() {
  modal(`<h2>New course</h2><p class="muted">One course per subject or exam. You'll add material to it next.</p>
    <form id="nc" class="stack" style="margin-top:14px">
      <label class="field"><span>Course name</span><input type="text" id="nc-name" placeholder="e.g. Software Engineering, Cell Biology" autofocus required maxlength="80"></label>
      <label class="field"><span>Language for generated content</span>
        <select id="nc-lang"><option value="auto">Same as my material (recommended)</option><option>English</option><option>Swedish</option><option>German</option><option>French</option><option>Spanish</option></select>
        <div class="help">Flashcards, exams and answers will be written in this language.</div></label>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">Create course</button></div>
    </form>`, { onOpen: (box, close) => {
    $("#nc", box).onsubmit = async (e) => {
      e.preventDefault();
      const name = $("#nc-name", box).value.trim(); if (!name) return;
      const c = await act("createCourse", { name, language: $("#nc-lang", box).value });
      close(); await refreshSidebar(); location.hash = `#/course/${c.id}`;
    };
  } });
}

// ------------------------------------------------------------------ router
async function route() {
  const parts = (location.hash.replace(/^#\/?/, "") || "").split("/").filter(Boolean);
  state.route = parts;
  refreshSidebar();
  $("#drawer").hidden = true;
  const main = $("#main");
  main.scrollTop = 0;
  if (parts[0] === "course" && parts[1]) await renderCourse(main, parts[1], parts[2] || "overview", parts.slice(3));
  else if (parts[0] === "settings") await renderSettings(main);
  else await renderHome(main);
}

// Count a study minute only while the window is focused, a course is open and you've interacted recently.
let lastInput = Date.now();
["keydown", "mousedown", "wheel", "mousemove"].forEach((ev) => document.addEventListener(ev, () => (lastInput = Date.now()), { passive: true }));
setInterval(() => {
  if (document.hasFocus() && state.route[0] === "course" && Date.now() - lastInput < 120_000) act("tick", { courseId: state.route[1] });
}, 60_000);

async function boot() {
  const init = await act("init");
  Object.assign(state, init);
  applyTheme();
  $("#new-course").onclick = newCourseDialog;
  window.addEventListener("hashchange", route);
  await refreshSidebar();
  await route();
}
boot();
