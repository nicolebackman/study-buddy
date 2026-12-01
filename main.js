// Study Buddy — turns your course material into many ways of studying it.
// Main process: owns the window, everything saved to disk, file reading and the AI calls.
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, clipboard, nativeTheme, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const ai = require("./ai");
const ingest = require("./ingest");
const features = require("./features");
const { Index } = require("./retrieval");
const PKG = require("./package.json");

const DEV = !app.isPackaged;
if (DEV && process.env.SB_USERDATA) app.setPath("userData", process.env.SB_USERDATA);
if (!DEV) delete process.env.SB_MOCK_AI; // the fake AI exists only for testing from source
if (!app.requestSingleInstanceLock()) app.quit();

const id = () => crypto.randomBytes(6).toString("hex");
const today = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const DAY = 86_400_000;

// ---------------------------------------------------------------- storage
const DIR = () => app.getPath("userData");
const DATA_FILE = () => path.join(DIR(), "study-data.json");
const FILES_DIR = () => path.join(DIR(), "files");
const CHUNKS_FILE = (courseId) => path.join(DIR(), "chunks", `${courseId}.json`);
const DEFAULT_SETTINGS = { dailyGoal: 25, newCardsPerDay: 20, theme: "system", reduceMotion: false, sounds: false };
const COLORS = ["violet", "sky", "mint", "pink", "lime", "red"];

let data = {
  settings: { ...DEFAULT_SETTINGS }, apiKeyEnc: "", aiProvider: "",
  courses: [], materials: [], cards: [], exams: [], interviews: [], podcasts: {}, chats: {},
  events: [], minutes: {}, onboarded: false,
};

function load() {
  let text;
  try { text = fs.readFileSync(DATA_FILE(), "utf8"); } catch { return; }
  try {
    const raw = JSON.parse(text);
    data = { ...data, ...raw, settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) } };
  } catch (e) {
    const backup = DATA_FILE().replace(/\.json$/, `-damaged-${Date.now()}.json`);
    try { fs.copyFileSync(DATA_FILE(), backup); } catch {}
    console.error("data file unreadable, backed up to", backup, e.message);
  }
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 200);
}
function saveNow() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(DIR(), { recursive: true });
    fs.writeFileSync(DATA_FILE() + ".tmp", JSON.stringify(data));
    fs.renameSync(DATA_FILE() + ".tmp", DATA_FILE());
  } catch (e) { console.error("save failed", e); }
}

// Passages are kept per course in their own file and loaded on demand.
const chunkCache = new Map();
function getChunks(courseId) {
  if (!chunkCache.has(courseId)) {
    let list = [];
    try { list = JSON.parse(fs.readFileSync(CHUNKS_FILE(courseId), "utf8")); } catch {}
    chunkCache.set(courseId, { list, index: null });
  }
  return chunkCache.get(courseId);
}
function setChunks(courseId, list) {
  fs.mkdirSync(path.dirname(CHUNKS_FILE(courseId)), { recursive: true });
  fs.writeFileSync(CHUNKS_FILE(courseId), JSON.stringify(list));
  chunkCache.set(courseId, { list, index: null });
}
function getIndex(courseId) {
  const c = getChunks(courseId);
  if (!c.index) c.index = new Index(c.list);
  return c.index;
}

function getApiKey() {
  if (!data.apiKeyEnc) return "";
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(data.apiKeyEnc, "base64")) : ""; } catch { return ""; }
}
function setApiKey(key) {
  key = ai.cleanKey(key);
  if (!key) { data.apiKeyEnc = ""; data.aiProvider = ""; return; }
  const provider = ai.detectProvider(key);
  if (!provider) throw new Error("unknown_key");
  if (!safeStorage.isEncryptionAvailable()) throw new Error("encryption_unavailable"); // never store the key in plain text
  data.apiKeyEnc = safeStorage.encryptString(key).toString("base64");
  data.aiProvider = provider;
}
function needKey() { const k = getApiKey(); if (!k) throw new Error("no_key"); return k; }

const course = (cid) => { const c = data.courses.find((x) => x.id === cid); if (!c) throw new Error("Course not found"); return c; };

// ---------------------------------------------------------------- progress tracking
// One event per practice attempt. s = how well it went, 0..1. Used for mastery, XP, streaks and charts.
const XP = { card: 2, game: 1, mcq: 3, open: 6, interview: 10, chat: 1, podcast: 5 };
function logEvent(e) {
  data.events.push({ t: Date.now(), ...e });
  if (data.events.length > 30000) data.events.splice(0, data.events.length - 30000);
  save();
}
function xpOf(e) { return Math.round((XP[e.k] || 1) * (e.s == null ? 1 : 0.5 + e.s)); }

function streakInfo() {
  const days = new Set(data.events.map((e) => today(e.t)));
  Object.keys(data.minutes).forEach((d) => days.add(d));
  let streak = 0;
  let t = Date.now();
  if (!days.has(today(t))) t -= DAY; // today doesn't break the streak until it's over
  while (days.has(today(t))) { streak++; t -= DAY; }
  let best = 0, run = 0, prev = null;
  [...days].sort().forEach((d) => { const cur = new Date(d).getTime(); run = prev && cur - prev <= DAY * 1.5 ? run + 1 : 1; best = Math.max(best, run); prev = cur; });
  return { streak, best, studiedToday: days.has(today()) };
}

// Mastery of a topic: recency-weighted average of the last attempts, shrunk toward 0 when there are few.
function topicMastery(courseId, topicId) {
  const ev = data.events.filter((e) => e.c === courseId && e.topic === topicId && e.s != null).slice(-25);
  if (!ev.length) return null;
  let w = 0, sum = 0;
  ev.forEach((e, i) => { const wi = Math.pow(1.15, i); w += wi; sum += wi * e.s; });
  const confidence = Math.min(1, ev.length / 8);
  return Math.round((sum / w) * confidence * 100);
}

function stats(courseId) {
  const ev = courseId ? data.events.filter((e) => e.c === courseId) : data.events;
  const xp = data.events.reduce((a, e) => a + xpOf(e), 0);
  const level = Math.floor(Math.sqrt(xp / 60)) + 1;
  const lvlStart = Math.pow(level - 1, 2) * 60, lvlEnd = Math.pow(level, 2) * 60;
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = today(Date.now() - i * DAY);
    const m = data.minutes[d] || {};
    const minutes = courseId ? m[courseId] || 0 : Object.values(m).reduce((a, b) => a + b, 0);
    const items = ev.filter((e) => today(e.t) === d).length;
    days.push({ day: d, minutes, items });
  }
  const courses = (courseId ? data.courses.filter((c) => c.id === courseId) : data.courses).map((c) => {
    const cards = data.cards.filter((k) => k.courseId === c.id);
    const due = queueCount(c.id);
    const topics = (c.topics || []).map((t) => ({ id: t.id, title: t.title, mastery: topicMastery(c.id, t.id), attempts: data.events.filter((e) => e.c === c.id && e.topic === t.id).length }));
    const exams = data.exams.filter((x) => x.courseId === c.id).flatMap((x) => x.attempts.filter((a) => a.finishedAt).map((a) => ({ t: a.finishedAt, pct: Math.round((a.score / a.max) * 100), title: x.title })))
      .sort((a, b) => a.t - b.t);
    const ivs = data.interviews.filter((x) => x.courseId === c.id).map((x) => { const g = x.turns.filter((t) => t.grade); return g.length ? { t: x.startedAt, avg: g.reduce((a, t) => a + t.grade.score, 0) / g.length } : null; }).filter(Boolean);
    const practiced = topics.filter((t) => t.mastery != null);
    return {
      id: c.id, name: c.name, color: c.color, cards: cards.length, due, mature: cards.filter((k) => k.interval >= 21).length,
      learning: cards.filter((k) => k.reps > 0 && k.interval < 21).length, newCards: cards.filter((k) => !k.reps).length,
      topics, exams, interviews: ivs,
      mastery: practiced.length && topics.length ? Math.round(topics.reduce((a, t) => a + (t.mastery || 0), 0) / topics.length) : null,
      materials: data.materials.filter((m) => m.courseId === c.id).length,
    };
  });
  // Calibration: how often you were right when you said you were sure vs. unsure.
  const cal = { sure: [0, 0], unsure: [0, 0] };
  ev.filter((e) => e.conf && e.s != null).forEach((e) => { const b = cal[e.conf]; if (b) { b[0] += e.s >= 0.6 ? 1 : 0; b[1]++; } });
  const byKind = {};
  ev.forEach((e) => (byKind[e.k] = (byKind[e.k] || 0) + 1));
  const accuracy = ev.filter((e) => e.s != null && e.t > Date.now() - 7 * DAY);
  return {
    xp, level, levelProgress: (xp - lvlStart) / (lvlEnd - lvlStart), xpToNext: lvlEnd - xp, ...streakInfo(),
    todayMinutes: courseId ? (data.minutes[today()] || {})[courseId] || 0 : Object.values(data.minutes[today()] || {}).reduce((a, b) => a + b, 0),
    dailyGoal: data.settings.dailyGoal, days, courses, byKind,
    calibration: { sure: cal.sure[1] ? Math.round((cal.sure[0] / cal.sure[1]) * 100) : null, sureN: cal.sure[1], unsure: cal.unsure[1] ? Math.round((cal.unsure[0] / cal.unsure[1]) * 100) : null, unsureN: cal.unsure[1] },
    weekAccuracy: accuracy.length ? Math.round((accuracy.reduce((a, e) => a + e.s, 0) / accuracy.length) * 100) : null,
    totalItems: ev.length,
  };
}

// Cards waiting today: reviews that are due plus today's allowance of new cards.
function queueCount(cid) {
  const cards = data.cards.filter((k) => k.courseId === cid);
  return cards.filter((k) => k.reps && k.due <= Date.now()).length + Math.min(cards.filter((k) => !k.reps).length, data.settings.newCardsPerDay);
}

// The single most useful next thing to do, so the student doesn't have to decide (reduces choice overload).
function nextStep(cid) {
  const c = course(cid);
  const mats = data.materials.filter((m) => m.courseId === cid && m.status === "ready");
  if (!mats.length) return { kind: "upload", title: "Add your material", why: "Upload notes, slides, a textbook chapter or past exams to begin." };
  if (!c.topics) return { kind: "analyze", title: "Map out the course", why: "Study Buddy splits your material into topics so it can track what you've mastered." };
  const due = queueCount(cid);
  if (due) return { kind: "review", title: `Study ${due} flashcard${due === 1 ? "" : "s"}`, why: `About ${Math.max(1, Math.round(due * 0.25))} min. Reviewing right before you'd forget is what makes memories stick.` };
  const topics = c.topics.map((t) => ({ ...t, m: topicMastery(cid, t.id) }));
  const fresh = topics.find((t) => t.m == null);
  if (fresh) return { kind: "cards", topicId: fresh.id, title: `Start “${fresh.title}”`, why: "You haven't practised this topic yet. Make a few flashcards to get a first feel for it." };
  const weakest = topics.sort((a, b) => a.m - b.m)[0];
  if (weakest.m < 70) return { kind: "interview", topicId: weakest.id, title: `Strengthen “${weakest.title}”`, why: `Your weakest topic (${weakest.m}%). Explaining it out loud in a short mock interview deepens understanding.` };
  return { kind: "exam", title: "Take a mixed practice exam", why: "Every topic is looking solid. A mixed exam checks you can recall it all under exam conditions." };
}

// ---------------------------------------------------------------- spaced repetition (SM-2, simplified)
// grade: 0 again, 1 hard, 2 good, 3 easy
function schedule(card, grade) {
  const now = Date.now();
  card.reps = (card.reps || 0) + 1;
  card.ease = card.ease || 2.5;
  if (grade === 0) {
    card.lapses = (card.lapses || 0) + 1;
    card.interval = 0;
    card.ease = Math.max(1.3, card.ease - 0.2);
    card.due = now + 60_000; // see it again in this session
  } else {
    if (!card.interval) card.interval = grade === 3 ? 4 : grade === 2 ? 1 : 0.5;
    else card.interval = card.interval * (grade === 1 ? 1.2 : grade === 2 ? card.ease : card.ease * 1.3);
    card.ease = Math.max(1.3, card.ease + (grade === 1 ? -0.15 : grade === 3 ? 0.15 : 0));
    card.interval = Math.min(365, card.interval);
    card.due = now + card.interval * DAY;
  }
  card.last = now;
}
const previewIntervals = (card) => [0, 1, 2, 3].map((g) => { const c = { ...card }; schedule(c, g); return c.due - Date.now(); });

// ---------------------------------------------------------------- ingesting material
function guessKind(name, ext) {
  if (/(exam|tenta|tentamen|quiz|midterm|final|prov)/i.test(name)) return "exam";
  if (ext === ".pptx" || /(slide|lecture|föreläsning|lect)/i.test(name)) return "slides";
  return "notes";
}

// Turn dropped or picked paths into a flat list of files: folders are searched (subfolders too)
// for the file types Study Buddy can read. Hidden files, app bundles and package folders are skipped.
const MAX_FOLDER_FILES = 300;
function expandPaths(paths) {
  const files = []; let unsupported = 0, tooMany = false;
  const walk = (p, inFolder) => {
    if (files.length >= MAX_FOLDER_FILES) { tooMany = true; return; }
    let st; try { st = fs.statSync(p); } catch { return; }
    const base = path.basename(p);
    if (st.isDirectory()) {
      if (inFolder && (base.startsWith(".") || /^(node_modules|__MACOSX)$/.test(base) || /\.(app|bundle|photoslibrary)$/i.test(base))) return;
      let names = []; try { names = fs.readdirSync(p).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); } catch { return; }
      for (const n of names) walk(path.join(p, n), true);
    } else if (st.isFile()) {
      if (inFolder && base.startsWith(".")) return;
      // A file picked on its own is always tried (and gets a clear error if unsupported); inside a folder, others are just skipped.
      if (inFolder && !ingest.SUPPORTED.includes(path.extname(p).toLowerCase())) { unsupported++; return; }
      files.push({ file: p, size: st.size, folder: inFolder ? path.basename(path.dirname(p)) : "" });
    }
  };
  for (const p of paths) walk(p, false);
  return { files, unsupported, tooMany };
}

// Add files (and folders) to a course. Every file shows up right away as "Waiting…", then they're read
// one at a time in the background so a big folder doesn't freeze the screen.
function addFiles(courseId, paths) {
  course(courseId);
  const { files, unsupported, tooMany } = expandPaths(paths);
  const have = new Set(data.materials.filter((x) => x.courseId === courseId).map((x) => x.name + "|" + (x.size || "")));
  const added = []; let duplicates = 0;
  for (const { file, size, folder } of files) {
    const ext = path.extname(file).toLowerCase();
    const name = path.basename(file);
    if (have.has(name + "|" + size)) { duplicates++; continue; } // already in this course: adding a folder again only adds what's new
    have.add(name + "|" + size);
    const m = { id: id(), courseId, name, ext, size, folder, kind: guessKind(name, ext), status: "queued", addedAt: Date.now(), pages: 0, chunks: 0, chars: 0, error: "" };
    data.materials.push(m); added.push(m);
    if (!ingest.SUPPORTED.includes(ext)) { m.status = "error"; m.error = "This file type isn't supported. Use PDF, Word (.docx), PowerPoint (.pptx), .txt, .md or an image (PNG, JPG, HEIC)."; continue; }
    try {
      fs.mkdirSync(FILES_DIR(), { recursive: true });
      fs.copyFileSync(file, path.join(FILES_DIR(), m.id + ext));
    } catch (e) { m.status = "error"; m.error = "Couldn't copy the file: " + e.message; continue; }
    queueRead(m);
  }
  save(); send("materials", courseId);
  return { added, duplicates, unsupported, tooMany, limit: MAX_FOLDER_FILES };
}

// One file is read at a time; the rest wait their turn.
let readChain = Promise.resolve();
function queueRead(m) {
  readChain = readChain.then(() => data.materials.includes(m) ? readMaterial(m) : null).catch(() => {});
  return readChain;
}

// Pull the text out of Study Buddy's stored copy of a file and add its passages to the course.
// Also used by "Try again" on a file that failed before.
async function readMaterial(m) {
  const courseId = m.courseId;
  m.status = "reading"; m.error = "";
  send("materials", courseId);
  try {
    let lastSent = 0;
    const parts = await ingest.extract(path.join(FILES_DIR(), m.id + m.ext), (msg) => {
      m.progress = msg;
      if (Date.now() - lastSent > 400) { lastSent = Date.now(); send("materials", courseId); }
    });
    m.progress = "";
    m.scannedPages = parts.filter((p) => p.scanned).length;
    const chunks = ingest.chunk(parts);
    m.pages = parts.length;
    if (!chunks.length) throw new Error(ingest.IMAGES.includes(m.ext) || m.ext === ".pdf" ? "No readable text found, even after scanning it. Try a sharper scan or photo." : "No text found in this file.");
    if (!data.materials.includes(m)) return m; // removed while it was being read
    const c = course(courseId);
    c.nextChunk = c.nextChunk || 1;
    const existing = getChunks(courseId).list.filter((k) => k.mid !== m.id);
    const fresh = chunks.map((k) => ({ n: c.nextChunk++, mid: m.id, file: m.name, kind: m.kind, loc: k.loc, label: k.label, text: k.text }));
    setChunks(courseId, existing.concat(fresh));
    m.chunks = fresh.length; m.chars = fresh.reduce((a, k) => a + k.text.length, 0); m.status = "ready";
    if (c.topics) c.topicsStale = true; // new material: offer to refresh the topic map
  } catch (e) {
    m.progress = "";
    m.status = "error"; m.error = e.message === "unsupported" ? "Unsupported file." : e.message;
  }
  save(); send("materials", courseId);
  return m;
}

function removeMaterial(mid) {
  const m = data.materials.find((x) => x.id === mid); if (!m) return;
  data.materials = data.materials.filter((x) => x.id !== mid);
  const list = getChunks(m.courseId).list.filter((c) => c.mid !== mid);
  setChunks(m.courseId, list);
  try { fs.unlinkSync(path.join(FILES_DIR(), m.id + m.ext)); } catch {}
  const c = data.courses.find((x) => x.id === m.courseId);
  if (c && c.topics) c.topicsStale = true;
  save();
}

// ---------------------------------------------------------------- long AI jobs (cancellable)
const jobs = new Map();
async function runJob(jobId, fn) {
  const ctl = new AbortController();
  if (jobId) jobs.set(jobId, ctl);
  try { return { ok: true, value: await fn(ctl.signal) }; }
  catch (e) { console.error(e); return { ok: false, error: ai.friendlyError(e) }; }
  finally { if (jobId) jobs.delete(jobId); }
}

// ---------------------------------------------------------------- windows
let win = null;
function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 820, minWidth: 900, minHeight: 600, show: false, title: "Study Buddy",
    titleBarStyle: "hiddenInset", trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#16141A" : "#FAF7F2",
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file:")) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.on("closed", () => (win = null));
}

// Open a PDF at the cited page in Chromium's built-in viewer; other files open in their default app.
function openOriginal(mid, loc) {
  const m = data.materials.find((x) => x.id === mid); if (!m) return;
  const file = path.join(FILES_DIR(), m.id + m.ext);
  if (m.ext === ".pdf") {
    const v = new BrowserWindow({ width: 900, height: 1000, title: `${m.name}, page ${loc}`, webPreferences: { plugins: true, contextIsolation: true } });
    v.loadURL(require("url").pathToFileURL(file).href + `#page=${loc}`);
  } else shell.openPath(file);
}

// ---------------------------------------------------------------- actions from the window
const ACTIONS = {
  init: () => ({
    settings: data.settings, hasKey: !!data.apiKeyEnc, provider: data.aiProvider ? ai.PROVIDERS[data.aiProvider].name : "",
    courses: data.courses, onboarded: data.onboarded, version: PKG.version, colors: COLORS,
  }),
  readClipboard: async () => String((await clipboard.readText()) || "").trim().slice(0, 400), // async in recent Electron
  setOnboarded: () => { data.onboarded = true; save(); },
  saveSettings: (s) => { data.settings = { ...data.settings, ...s }; save(); return data.settings; },
  setKey: async (key) => {
    try {
      key = ai.cleanKey(key);
      // Check the key works before saving it, so mistakes show up now and not mid-exam. This check is free.
      if (key) await ai.verifyKey(key);
      setApiKey(key); save();
      return { ok: true, provider: data.aiProvider ? ai.PROVIDERS[data.aiProvider].name : "" };
    } catch (e) {
      if (e.message === "unknown_key") return { ok: false, error: "That doesn't look like a Claude (sk-ant-…), ChatGPT (sk-…) or Gemini (AIza…) key." };
      if (e.message === "encryption_unavailable") return { ok: false, error: "Your Mac's Keychain isn't available, so the key can't be stored safely." };
      if (e.status === 401 || e.status === 403) {
        const name = ai.PROVIDERS[ai.detectProvider(key)].name;
        return { ok: false, error: `${name} didn't accept this key. It may be mistyped, cut off, or deleted. Copy it again from your ${name} account page and paste it here.` };
      }
      return { ok: false, error: ai.friendlyError(e) };
    }
  },

  // courses
  createCourse: ({ name, language }) => {
    const c = { id: id(), name: String(name || "").trim() || "Untitled course", color: COLORS[data.courses.length % COLORS.length], language: language || "auto", createdAt: Date.now(), topics: null, nextChunk: 1, examDate: "" };
    data.courses.push(c); save(); return c;
  },
  updateCourse: ({ id: cid, ...patch }) => { const c = course(cid); ["name", "language", "color", "examDate"].forEach((k) => { if (k in patch) c[k] = patch[k]; }); save(); return c; },
  deleteCourse: (cid) => {
    data.materials.filter((m) => m.courseId === cid).forEach((m) => { try { fs.unlinkSync(path.join(FILES_DIR(), m.id + m.ext)); } catch {} });
    try { fs.unlinkSync(CHUNKS_FILE(cid)); } catch {}
    chunkCache.delete(cid);
    for (const k of ["courses"]) data[k] = data[k].filter((x) => x.id !== cid);
    for (const k of ["materials", "cards", "exams", "interviews"]) data[k] = data[k].filter((x) => x.courseId !== cid);
    data.events = data.events.filter((e) => e.c !== cid);
    delete data.podcasts[cid]; delete data.chats[cid];
    save(); return true;
  },
  courses: () => data.courses,
  course: (cid) => course(cid),

  // material
  materials: (cid) => data.materials.filter((m) => m.courseId === cid),
  pickFiles: async (cid) => {
    const r = await dialog.showOpenDialog(win, { buttonLabel: "Add", message: "Choose files or whole folders. Folders are searched for files Study Buddy can read.", properties: ["openFile", "openDirectory", "multiSelections"], filters: [{ name: "Study material", extensions: ["pdf", "docx", "pptx", "txt", "md", "markdown", "png", "jpg", "jpeg", "heic", "tif", "tiff", "webp"] }] });
    if (r.canceled) return null;
    return addFiles(cid, r.filePaths);
  },
  addFiles: ({ courseId, files }) => addFiles(courseId, files),
  setMaterialKind: ({ id: mid, kind }) => {
    const m = data.materials.find((x) => x.id === mid); if (!m) return;
    m.kind = kind;
    const list = getChunks(m.courseId).list; list.forEach((c) => { if (c.mid === mid) c.kind = kind; }); setChunks(m.courseId, list);
    save();
  },
  removeMaterial: (mid) => removeMaterial(mid),
  retryMaterial: async (mid) => {
    const m = data.materials.find((x) => x.id === mid);
    if (!m || !ingest.SUPPORTED.includes(m.ext) || !fs.existsSync(path.join(FILES_DIR(), m.id + m.ext))) return null;
    m.status = "queued"; m.error = ""; send("materials", m.courseId);
    await queueRead(m);
    return m;
  },
  passage: ({ courseId, n }) => {
    const c = getChunks(courseId).list.find((x) => x.n === n); if (!c) return null;
    const m = data.materials.find((x) => x.id === c.mid);
    return { ...c, ext: m ? m.ext : "", exists: !!m };
  },
  openOriginal: ({ mid, loc }) => openOriginal(mid, loc),

  // topic map
  analyze: ({ courseId, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId); const chunks = getChunks(courseId).list;
    if (!chunks.length) throw new Error("Add some material first.");
    const out = await features.analyze(needKey(), c, chunks, signal);
    c.topics = out.topics; c.overview = out.overview; c.detectedLanguage = out.language; c.topicsStale = false; c.analyzedAt = Date.now();
    save(); return c;
  }),
  renameTopic: ({ courseId, topicId, title }) => { const t = (course(courseId).topics || []).find((x) => x.id === topicId); if (t) t.title = title; save(); },

  // ask
  chatHistory: (cid) => data.chats[cid] || [],
  clearChat: (cid) => { data.chats[cid] = []; save(); },
  ask: ({ courseId, question, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId);
    const hist = data.chats[courseId] || (data.chats[courseId] = []);
    const res = await features.chat(needKey(), c, getIndex(courseId), hist, question, signal);
    hist.push({ role: "user", text: question, t: Date.now() }, { role: "assistant", text: res.text, sources: res.sources, t: Date.now() });
    if (hist.length > 200) hist.splice(0, hist.length - 200);
    logEvent({ c: courseId, k: "chat" });
    return res;
  }),

  // flashcards
  cards: (cid) => data.cards.filter((k) => k.courseId === cid),
  generateCards: ({ courseId, topicIds, count, style, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId);
    const made = await features.flashcards(needKey(), c, getChunks(courseId).list, { topicIds, count, style }, signal);
    const now = Date.now();
    const cards = made.map((k) => ({ id: id(), courseId, ...k, created: now, due: now, interval: 0, ease: 2.5, reps: 0, lapses: 0, last: 0 }));
    data.cards.push(...cards); save(); return cards;
  }),
  saveCard: (card) => {
    const now = Date.now();
    if (card.id) { const k = data.cards.find((x) => x.id === card.id); if (k) Object.assign(k, { front: card.front, back: card.back, hint: card.hint || "", topicId: card.topicId || k.topicId }); save(); return k; }
    const k = { id: id(), courseId: card.courseId, front: card.front, back: card.back, hint: card.hint || "", topicId: card.topicId || null, refs: [], created: now, due: now, interval: 0, ease: 2.5, reps: 0, lapses: 0, last: 0, own: true };
    data.cards.push(k); save(); return k;
  },
  deleteCards: (ids) => { const s = new Set(ids); const removed = data.cards.filter((k) => s.has(k.id)); data.cards = data.cards.filter((k) => !s.has(k.id)); save(); return removed; },
  restoreCards: (cards) => { data.cards.push(...cards); save(); },
  reviewQueue: ({ courseId, topicIds, cram }) => {
    let list = data.cards.filter((k) => k.courseId === courseId && (!topicIds || !topicIds.length || topicIds.includes(k.topicId)));
    if (!cram) {
      const due = list.filter((k) => k.reps && k.due <= Date.now()).sort((a, b) => a.due - b.due);
      const fresh = list.filter((k) => !k.reps).slice(0, data.settings.newCardsPerDay);
      list = due.concat(fresh);
    }
    // Interleave topics: mixing them is harder in the moment but makes learning stick better.
    return list.map((k) => ({ k, r: Math.random() })).sort((a, b) => a.r - b.r).map((x) => ({ ...x.k, preview: previewIntervals(x.k) }));
  },
  reviewCard: ({ id: cardId, grade, ms }) => {
    const k = data.cards.find((x) => x.id === cardId); if (!k) return;
    schedule(k, grade);
    logEvent({ c: k.courseId, k: "card", topic: k.topicId, s: [0, 0.6, 0.85, 1][grade], ms });
    return { ...k, preview: previewIntervals(k) };
  },
  gameResult: ({ courseId, results }) => { results.forEach((r) => logEvent({ c: courseId, k: "game", topic: r.topicId, s: r.ok ? 1 : 0 })); },

  // exams
  exams: (cid) => data.exams.filter((x) => x.courseId === cid).sort((a, b) => b.createdAt - a.createdAt),
  generateExam: ({ courseId, cfg, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId);
    const ex = await features.exam(needKey(), c, getChunks(courseId).list, cfg, signal);
    if (!ex.questions.length) throw new Error("The AI didn't return any questions. Try again.");
    const e = { id: id(), courseId, title: ex.title, cfg, questions: ex.questions, createdAt: Date.now(), attempts: [] };
    data.exams.push(e); save(); return e;
  }),
  deleteExam: (eid) => { data.exams = data.exams.filter((x) => x.id !== eid); save(); },
  submitExam: ({ examId, answers, confidence, startedAt, jobId }) => runJob(jobId, async (signal) => {
    const ex = data.exams.find((x) => x.id === examId); if (!ex) throw new Error("Exam not found");
    const c = course(ex.courseId);
    const results = await features.gradeExam(needKey(), c, getChunks(ex.courseId).list, ex, answers, signal);
    const max = ex.questions.reduce((a, q) => a + q.points, 0);
    const score = ex.questions.reduce((a, q) => a + ((results[q.id] && results[q.id].score) || 0), 0);
    const attempt = { id: id(), answers, confidence, results, score, max, startedAt, finishedAt: Date.now() };
    ex.attempts.push(attempt);
    ex.questions.forEach((q) => logEvent({ c: ex.courseId, k: q.type === "mcq" ? "mcq" : "open", topic: q.topicId, s: ((results[q.id] && results[q.id].score) || 0) / q.points, conf: confidence[q.id] }));
    save(); return { exam: ex, attempt };
  }),

  // interviews
  interviews: (cid) => data.interviews.filter((x) => x.courseId === cid).sort((a, b) => b.startedAt - a.startedAt),
  startInterview: ({ courseId, style, topicIds, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId);
    const s = { id: id(), courseId, style, topicIds: topicIds || [], turns: [], startedAt: Date.now(), endedAt: 0, summary: "" };
    const r = await features.interviewTurn(needKey(), c, getChunks(courseId).list, s, signal);
    if (!r.next) throw new Error("The AI didn't ask a question. Try again.");
    s.turns.push({ ...r.next, a: "", grade: null });
    data.interviews.push(s); save(); return s;
  }),
  answerInterview: ({ sessionId, answer, jobId }) => runJob(jobId, async (signal) => {
    const s = data.interviews.find((x) => x.id === sessionId); if (!s) throw new Error("Session not found");
    const c = course(s.courseId);
    const last = s.turns[s.turns.length - 1];
    last.a = answer;
    const r = await features.interviewTurn(needKey(), c, getChunks(s.courseId).list, s, signal);
    if (r.grade) { last.grade = r.grade; logEvent({ c: s.courseId, k: "interview", topic: last.topicId, s: r.grade.score / 10 }); }
    if (r.next) s.turns.push({ ...r.next, a: "", grade: null });
    save(); return s;
  }),
  endInterview: ({ sessionId, jobId }) => runJob(jobId, async (signal) => {
    const s = data.interviews.find((x) => x.id === sessionId); if (!s) throw new Error("Session not found");
    const last = s.turns[s.turns.length - 1];
    if (last && !last.a) s.turns.pop(); // drop the unanswered question
    s.endedAt = Date.now();
    try { s.summary = await features.interviewSummary(needKey(), course(s.courseId), s, signal); } catch (e) { s.summary = ""; }
    save(); return s;
  }),
  deleteInterview: (sid) => { data.interviews = data.interviews.filter((x) => x.id !== sid); save(); },

  // podcasts
  podcasts: (cid) => data.podcasts[cid] || null,
  planPodcasts: ({ courseId, minutes, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId);
    const episodes = await features.podcastPlan(needKey(), c, getChunks(courseId).list, { minutes }, signal);
    data.podcasts[courseId] = { minutes, createdAt: Date.now(), episodes };
    save(); return data.podcasts[courseId];
  }),
  makeEpisode: ({ courseId, episodeId, jobId }) => runJob(jobId, async (signal) => {
    const c = course(courseId); const p = data.podcasts[courseId];
    const ep = p.episodes.find((e) => e.id === episodeId);
    ep.content = await features.podcastEpisode(needKey(), c, getChunks(courseId).list, ep, { minutes: p.minutes }, signal);
    ep.madeAt = Date.now();
    save(); return ep;
  }),
  markListened: ({ courseId, episodeId, listened }) => {
    const ep = (data.podcasts[courseId] || { episodes: [] }).episodes.find((e) => e.id === episodeId); if (!ep) return;
    ep.listened = listened;
    if (listened) ep.topicIds.forEach((t) => logEvent({ c: courseId, k: "podcast", topic: t }));
    save();
  },
  exportEpisode: async ({ courseId, episodeId }) => {
    const c = course(courseId); const ep = data.podcasts[courseId].episodes.find((e) => e.id === episodeId);
    const doc = features.podcastSourceDoc(c, getChunks(courseId).list, ep, ep.content || {});
    const safe = `${c.name} - ${ep.title}`.replace(/[\/:*?"<>|]/g, "-").slice(0, 120);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath("downloads"), safe + ".md"), filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, doc);
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  },

  // misc
  copy: (text) => { clipboard.writeText(String(text || "")); return true; },
  openExternal: (url) => { if (/^https:\/\/(notebooklm\.google\.com|github\.com|console\.anthropic\.com|platform\.openai\.com|aistudio\.google\.com)/.test(url)) shell.openExternal(url); },
  stats: (cid) => stats(cid),
  nextStep: (cid) => nextStep(cid),
  tick: ({ courseId }) => { // one active study minute
    const d = today(); data.minutes[d] = data.minutes[d] || {};
    const k = courseId || "_"; data.minutes[d][k] = (data.minutes[d][k] || 0) + 1; save();
  },
  cancel: (jobId) => { const j = jobs.get(jobId); if (j) j.abort(); },
};

ipcMain.handle("act", async (_e, name, payload) => {
  const fn = ACTIONS[name];
  if (!fn) throw new Error("unknown action " + name);
  return fn(payload);
});

app.setName("Study Buddy");
app.whenReady().then(() => {
  load();
  // Files that were still waiting or being read when the app last quit pick up where they left off.
  data.materials.filter((m) => m.status === "queued" || m.status === "reading").forEach((m) => {
    if (fs.existsSync(path.join(FILES_DIR(), m.id + m.ext))) { m.status = "queued"; queueRead(m); }
    else { m.status = "error"; m.error = "This file was interrupted while being added. Remove it and add it again."; }
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu" }, { role: "fileMenu" }, { role: "editMenu" },
    { label: "View", submenu: [{ role: "reload", visible: DEV }, { role: "toggleDevTools", visible: DEV }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { role: "windowMenu" },
  ]));
  createWindow();
  app.on("activate", () => { if (!win) createWindow(); });
});
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());
app.on("before-quit", saveNow);
