// Course overview: the next best step, material upload, the topic map and the study modes.
import { act, esc, $, $$, state, toast, runJob, needKeyCallout, plural, refreshSidebar } from "../app.js";

const KINDS = { notes: "Notes", slides: "Slides", book: "Textbook", exam: "Past exam", other: "Other" };

const MODES = [
  { tab: "ask", emoji: "💬", title: "Ask your material", text: "Get answers with links to the exact page they came from.", why: "Elaboration: asking why and how builds connected knowledge." },
  { tab: "cards", emoji: "🃏", title: "Flashcards & games", text: "Spaced-repetition cards, a matching game and a speed round.", why: "Retrieval practice + spacing: the two best-proven study techniques." },
  { tab: "exam", emoji: "📝", title: "Practice exam", text: "A realistic exam, graded with feedback. Uses your past exams' style.", why: "Testing under exam-like conditions improves recall on the day." },
  { tab: "interview", emoji: "🎙", title: "Mock interview", text: "Answer questions one at a time and get graded with tips.", why: "Explaining in your own words reveals gaps (the Feynman technique)." },
  { tab: "podcast", emoji: "🎧", title: "Podcast series", text: "Themed episodes for NotebookLM, for walks and commutes.", why: "Listening offers a second, low-effort way into the material." },
];

export async function renderOverview(el, course) {
  const [mats, next] = await Promise.all([act("materials", course.id), act("nextStep", course.id)]);
  const st = await act("stats", course.id);
  const cs = st.courses[0] || { topics: [] };
  const ready = mats.filter((m) => m.status === "ready");
  const busy = mats.some((m) => m.status === "queued" || m.status === "reading");
  el.innerHTML = `<div class="stack">
    ${busy && (next.kind === "upload" || next.kind === "analyze") ? `<div class="next-step"><div><div class="eyebrow">Your next step</div><h2>Reading your files…</h2><p>This page updates as each file is read. You can keep working in the meantime.</p></div></div>` : nextStepHtml(course, next)}
    <div class="grid two" style="align-items:start">
      <section class="card" aria-labelledby="mat-h">
        <div class="row spread"><h2 id="mat-h">Material</h2><span class="muted small" id="mat-count" role="status">${countText(mats)}</span></div>
        <div class="dropzone" id="drop" style="margin-top:12px">
          <div style="font-size:1.6rem" aria-hidden="true">⬆</div>
          <b>Drop files or a whole folder here</b> or <button class="link" id="pick">choose files or folders</button>
          <div class="help">PDF, Word, PowerPoint, text, or photos and scans (PNG, JPG, HEIC). Folders are searched, subfolders too. Lecture notes, slides, book chapters and past exams all help.</div>
        </div>
        ${mats.filter((m) => m.status === "error").length > 1 ? `<div class="callout bad" style="margin-top:12px"><span class="ico">⚠</span><div style="flex:1" class="small"><b>${mats.filter((m) => m.status === "error").length} files couldn't be read.</b> Try again, or remove the ones you don't need.</div><button class="btn small primary" id="retry-all">Try all again</button></div>` : ""}
        <div id="files" style="margin-top:10px">${mats.map(fileRow).join("")}</div>
        <p class="help" style="margin-top:10px">🔒 Files stay on this Mac; scans are read on your Mac too. When you use a study tool, the relevant passages are sent to your AI (${esc(state.provider || "the one you add in Settings")}). Avoid uploading other people's personal details.</p>
      </section>
      <section class="card" aria-labelledby="top-h">
        <div class="row spread"><h2 id="top-h">Topics</h2>${course.topics ? `<button class="btn small ghost" id="reanalyze">${course.topicsStale ? "Update with new material" : "Redo"}</button>` : ""}</div>
        <div id="topics" style="margin-top:8px">${topicsHtml(course, cs, ready.length)}</div>
      </section>
    </div>
    <section aria-labelledby="modes-h">
      <h2 id="modes-h" style="margin:8px 0 12px">Ways to study</h2>
      <div class="grid three">${MODES.map((m) => `<a class="mode-card" href="#/course/${course.id}/${m.tab}"><span class="emoji" aria-hidden="true">${m.emoji}</span><b>${m.title}</b><span class="small">${m.text}</span><span class="why">${m.why}</span></a>`).join("")}</div>
    </section>
  </div>`;

  const drop = $("#drop", el);
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
  drop.addEventListener("drop", async (e) => {
    e.preventDefault();
    const files = [...e.dataTransfer.files].map((f) => window.sb.pathFor(f)).filter(Boolean);
    if (files.length) await upload(() => act("addFiles", { courseId: course.id, files }));
  });
  $("#pick", el).onclick = () => upload(() => act("pickFiles", course.id));

  async function upload(fn) {
    const r = await fn();
    if (!r) return; // picker cancelled
    const { added, duplicates, unsupported, tooMany, limit } = r;
    const bad = added.filter((m) => m.status === "error");
    const good = added.length - bad.length;
    const notes = [];
    if (duplicates) notes.push(`${plural(duplicates, "file")} already in this course`);
    if (unsupported) notes.push(`${plural(unsupported, "other file")} Study Buddy can't read`);
    if (good) toast(`Adding ${plural(good, "file")}. They're read one by one; you can keep working.${notes.length ? ` Skipped ${notes.join(" and ")}.` : ""}`, { ms: 7000 });
    else if (!bad.length) toast(notes.length ? `Nothing new to add. Skipped ${notes.join(" and ")}.` : "No files Study Buddy can read were found there.", { bad: !notes.length, ms: 7000 });
    if (tooMany) toast(`Only the first ${limit} files were added. Add the rest folder by folder.`, { bad: true, ms: 9000 });
    bad.slice(0, 3).forEach((m) => toast(`${m.name}: ${m.error}`, { bad: true, ms: 9000 }));
    if (added.length) renderOverview(el, await act("course", course.id));
  }

  $$("[data-kind]", el).forEach((s) => (s.onchange = () => { act("setMaterialKind", { id: s.dataset.kind, kind: s.value }); toast(s.value === "exam" ? "Marked as a past exam. Practice exams will copy its style." : "Updated"); }));
  const retry = async (ids) => {
    let ok = 0; const failed = [];
    for (const id of ids) { const m = await act("retryMaterial", id); if (m && m.status === "ready") ok++; else failed.push(m ? `${m.name}: ${m.error}` : "A file can't be read. Remove it and add it again."); }
    if (ok) toast(`${plural(ok, "file")} added`);
    failed.slice(0, 3).forEach((f) => toast(f, { bad: true, ms: 9000 }));
    renderOverview(el, await act("course", course.id));
  };
  $$("[data-retry]", el).forEach((b) => (b.onclick = () => { b.disabled = true; b.textContent = "Trying…"; retry([b.dataset.retry]); }));
  const retryAll = $("#retry-all", el);
  if (retryAll) retryAll.onclick = () => { retryAll.disabled = true; retryAll.textContent = "Trying…"; retry(mats.filter((m) => m.status === "error").map((m) => m.id)); };
  $$("[data-remove]", el).forEach((b) => (b.onclick = async () => {
    const m = mats.find((x) => x.id === b.dataset.remove);
    await act("removeMaterial", m.id);
    toast(`Removed ${m.name}`); // the original file stays on your Mac; only Study Buddy's copy is removed
    renderOverview(el, await act("course", course.id));
  }));

  const analyzeBtn = $("#analyze", el) || $("#reanalyze", el);
  if (analyzeBtn) analyzeBtn.onclick = async () => {
    const box = $("#topics", el);
    const c = await runJob(box, { label: "Reading your material and mapping its topics…", hint: "Usually 20–60 seconds, longer for a lot of material.", action: "analyze", payload: { courseId: course.id } });
    if (c) { toast(`Found ${plural(c.topics.length, "topic")}`); renderOverview(el, c); }
  };
  const go = $("#next-go", el);
  if (go) go.onclick = () => {
    if (next.kind === "upload") $("#pick", el).click();
    else if (next.kind === "analyze") (analyzeBtn || {}).click && analyzeBtn.click();
  };

  live = { el, courseId: course.id };
  if (!listening) {
    listening = true;
    // Keep file statuses live while they're being read.
    window.sb.on("materials", async (cid) => {
      if (!live || cid !== live.courseId || !document.body.contains(live.el)) return;
      const f = $("#files", live.el); if (!f) return;
      const mats = await act("materials", cid);
      const busy = mats.some((m) => m.status === "queued" || m.status === "reading");
      // While files are being read, just refresh their rows; once all are done, redraw the page so counts,
      // buttons and the "update topics" hint catch up (unless the user is typing or choosing something there).
      if (busy || live.el.contains(document.activeElement) && document.activeElement.matches("select, input, textarea")) { f.innerHTML = mats.map(fileRow).join(""); const c = $("#mat-count", live.el); if (c) c.textContent = countText(mats); }
      else renderOverview(live.el, await act("course", cid));
    });
  }
  refreshSidebar();
}
let live = null, listening = false;

function countText(mats) {
  const ready = mats.filter((m) => m.status === "ready").length;
  const waiting = mats.filter((m) => m.status === "queued" || m.status === "reading").length;
  return waiting ? `${ready} of ${ready + waiting} read…` : plural(ready, "file");
}

function nextStepHtml(course, n) {
  const href = { review: `#/course/${course.id}/cards/review`, cards: `#/course/${course.id}/cards/new/${n.topicId || ""}`, interview: `#/course/${course.id}/interview/new/${n.topicId || ""}`, exam: `#/course/${course.id}/exam/new` }[n.kind];
  const label = { upload: "Add files", analyze: "Map topics", review: "Start review", cards: "Make flashcards", interview: "Start interview", exam: "Set up exam" }[n.kind];
  const btn = href ? `<a class="btn" href="${href}">${label} →</a>` : `<button class="btn" id="next-go">${label} →</button>`;
  return `<div class="next-step"><div><div class="eyebrow">Your next step</div><h2>${esc(n.title)}</h2><p>${esc(n.why)}</p></div>${btn}</div>`;
}

function fileRow(m) {
  const unit = [".png", ".jpg", ".jpeg", ".heic", ".tif", ".tiff", ".webp"].includes(m.ext) ? "image" : m.ext === ".pptx" ? "slides" : m.ext === ".pdf" ? "pages" : "sections";
  const status = m.status === "queued" ? `<span class="pill">Waiting…</span>` : m.status === "reading" ? `<span class="pill violet">${esc(m.progress || "Reading…")}</span>` : m.status === "error" ? `<span class="pill bad" title="${esc(m.error)}">Couldn't read</span>` : `<span class="small muted tnum">${unit === "image" ? "Image, text recognized" : `${m.pages} ${unit}`}${m.scannedPages && unit !== "image" ? ` · ${m.scannedPages} scanned` : ""}</span>`;
  return `<div class="file-row">
    <div class="file-ico" aria-hidden="true">${esc(m.ext.replace(".", "").toUpperCase().slice(0, 4))}</div>
    <div style="min-width:0"><div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(m.folder ? m.folder + " / " + m.name : m.name)}">${esc(m.name)}</div>${m.folder ? `<div class="small muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📁 ${esc(m.folder)}</div>` : ""}<div>${status}${m.status === "error" ? `<div class="small" style="color:var(--bad)">${esc(m.error)}</div><button class="link small" data-retry="${m.id}">Try again</button>` : ""}</div></div>
    ${m.status === "ready" ? `<select data-kind="${m.id}" aria-label="Type of material for ${esc(m.name)}">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${m.kind === k ? "selected" : ""}>${v}</option>`).join("")}</select>` : "<span></span>"}
    <button class="icon-btn" data-remove="${m.id}" aria-label="Remove ${esc(m.name)}" title="Remove from course">✕</button>
  </div>`;
}

function topicsHtml(course, cs, readyCount) {
  if (!readyCount) return `<p class="muted">Once you've added material, Study Buddy groups it into topics so you can study, and track mastery, one theme at a time.</p>`;
  if (!course.topics) return `${needKeyCallout()}<p class="muted" style="margin-top:10px">Let the AI read your material and split it into study topics. You need this for topic-focused practice and the progress dashboard.</p><button class="btn accent" id="analyze" ${state.hasKey ? "" : "disabled"}>Map my course into topics</button>`;
  const m = Object.fromEntries((cs.topics || []).map((t) => [t.id, t]));
  return (course.topicsStale ? `<div class="callout" style="margin-bottom:10px"><span class="ico">✨</span><div class="small">You've changed the material since the topics were made. Update them to include it.</div></div>` : "") +
    (course.overview ? `<p class="small muted">${esc(course.overview)}</p>` : "") +
    course.topics.map((t) => {
      const mm = m[t.id] && m[t.id].mastery;
      return `<div class="topic"><div class="row spread"><b>${esc(t.title)}</b>${mm == null ? `<span class="pill">Not practised</span>` : `<span class="pill ${mm >= 75 ? "good" : mm >= 45 ? "warn" : "bad"}" title="Mastery, based on your recent answers">${mm}%</span>`}</div>
        <div class="small muted">${esc(t.summary)}</div>
        ${mm != null ? `<div class="meter" style="margin-top:6px" role="meter" aria-valuenow="${mm}" aria-valuemin="0" aria-valuemax="100" aria-label="Mastery of ${esc(t.title)}"><i style="width:${mm}%"></i></div>` : ""}
      </div>`;
    }).join("");
}
