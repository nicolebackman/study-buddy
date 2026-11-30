// A course: header, tabs, and the tab's own view.
import { act, esc, $, $$, state, modal, confirmDialog, refreshSidebar, toast } from "../app.js";
import { renderOverview } from "./overview.js";
import { renderAsk } from "./ask.js";
import { renderCards } from "./cards.js";
import { renderExam } from "./exam.js";
import { renderInterview } from "./interview.js";
import { renderPodcast } from "./podcast.js";

export const TABS = [
  { id: "overview", label: "Overview", ico: "◎", view: renderOverview },
  { id: "ask", label: "Ask", ico: "💬", view: renderAsk },
  { id: "cards", label: "Flashcards & games", ico: "🃏", view: renderCards },
  { id: "exam", label: "Practice exam", ico: "📝", view: renderExam },
  { id: "interview", label: "Interview", ico: "🎙", view: renderInterview },
  { id: "podcast", label: "Podcasts", ico: "🎧", view: renderPodcast },
];

export async function renderCourse(main, courseId, tab, rest) {
  let course;
  try { course = await act("course", courseId); } catch { location.hash = "#/"; return; }
  const t = TABS.find((x) => x.id === tab) || TABS[0];
  const days = course.examDate ? Math.ceil((new Date(course.examDate) - new Date(new Date().toDateString())) / 86400000) : null;
  main.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow"><span class="dot" style="--c:var(--${course.color});display:inline-block;margin-right:6px"></span>Course</div>
        <h1>${esc(course.name)}</h1>
        ${days != null && days >= 0 ? `<div class="sub">${days === 0 ? "Exam today. You've got this." : `Exam in ${days} day${days === 1 ? "" : "s"}`}</div>` : ""}
      </div>
      <div class="row"><button class="btn small ghost" id="edit-course">Course settings</button></div>
    </div>
    <div class="tabs" role="tablist">${TABS.map((x) => `<a role="tab" class="tab" href="#/course/${course.id}/${x.id}" aria-selected="${x.id === t.id}"><span aria-hidden="true">${x.ico}</span>${x.label}</a>`).join("")}</div>
    <div id="tab"></div>
  </div>`;
  $("#edit-course").onclick = () => editCourse(course);
  await t.view($("#tab"), course, rest);
}

function editCourse(c) {
  modal(`<h2>Course settings</h2>
    <form id="ec" class="stack" style="margin-top:14px">
      <label class="field"><span>Name</span><input type="text" id="ec-name" value="${esc(c.name)}" maxlength="80" required></label>
      <label class="field"><span>Exam date (optional)</span><input type="date" id="ec-date" value="${esc(c.examDate || "")}"><div class="help">Shows a countdown so you can plan your spaced reviews.</div></label>
      <label class="field"><span>Language for generated content</span>
        <select id="ec-lang">${["auto", "English", "Swedish", "German", "French", "Spanish"].map((l) => `<option value="${l}" ${c.language === l ? "selected" : ""}>${l === "auto" ? "Same as my material" : l}</option>`).join("")}</select></label>
      <div><span class="eyebrow">Color</span><div class="chips" style="margin-top:6px">${state.colors.map((col) => `<button type="button" class="chip" data-col="${col}" aria-pressed="${c.color === col}" aria-label="${col}"><span class="dot" style="--c:var(--${col})"></span></button>`).join("")}</div></div>
      <hr>
      <div class="row spread"><div><b>Delete course</b><div class="small muted">Removes its material, flashcards, exams and progress.</div></div><button type="button" class="btn small danger" id="ec-del">Delete…</button></div>
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div>
    </form>`, { onOpen: (box, close) => {
    let color = c.color;
    $$("[data-col]", box).forEach((b) => (b.onclick = () => { color = b.dataset.col; $$("[data-col]", box).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
    $("#ec", box).onsubmit = async (e) => {
      e.preventDefault();
      await act("updateCourse", { id: c.id, name: $("#ec-name", box).value.trim() || c.name, examDate: $("#ec-date", box).value, language: $("#ec-lang", box).value, color });
      close(); await refreshSidebar(); window.dispatchEvent(new HashChangeEvent("hashchange"));
    };
    $("#ec-del", box).onclick = async () => {
      close();
      if (await confirmDialog({ title: `Delete “${c.name}”?`, body: "All its material, flashcards, exams, interviews and progress will be permanently deleted. This can't be undone." })) {
        await act("deleteCourse", c.id); await refreshSidebar(); toast("Course deleted"); location.hash = "#/";
      }
    };
  } });
}

// Shared: a row of topic chips. Returns a getter for the selected topic ids (empty = all).
export function topicPicker(el, course, selected = []) {
  if (!course.topics || !course.topics.length) { el.innerHTML = `<div class="small muted">Covers all your material. <a href="#/course/${course.id}/overview">Map the course into topics</a> to focus on one.</div>`; return () => []; }
  let sel = new Set(selected);
  const draw = () => {
    el.innerHTML = `<div class="chips"><button type="button" class="chip" data-t="" aria-pressed="${!sel.size}">All topics</button>${course.topics.map((t) => `<button type="button" class="chip" data-t="${t.id}" aria-pressed="${sel.has(t.id)}">${esc(t.title)}</button>`).join("")}</div>`;
    $$("[data-t]", el).forEach((b) => (b.onclick = () => { const id = b.dataset.t; if (!id) sel.clear(); else sel.has(id) ? sel.delete(id) : sel.add(id); draw(); }));
  };
  draw();
  return () => [...sel];
}

export const topicName = (course, id) => ((course.topics || []).find((t) => t.id === id) || {}).title || "";

export function noMaterial(course) {
  return `<div class="card empty"><div class="big-ico">📚</div><h2>Add material first</h2><p>Upload your notes, slides or past exams on the Overview tab, and this study mode will be built from them.</p><a class="btn primary" href="#/course/${course.id}/overview">Go to Overview</a></div>`;
}
