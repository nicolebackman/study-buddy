// Mock interview: one question at a time, graded with strengths, improvements and a model answer.
import { act, esc, $, $$, state, toast, runJob, needKeyCallout, confirmDialog, plural, md } from "../app.js";
import { topicPicker, topicName, noMaterial } from "./course.js";

const STYLES = [
  { id: "examiner", emoji: "🧑‍🏫", title: "Oral examiner", text: "Fair but rigorous. Starts with the basics, then digs deeper, and adapts to your answers." },
  { id: "socratic", emoji: "🤔", title: "Socratic tutor", text: "Guides you with questions and hints, so you reason your way to the answer." },
  { id: "teachback", emoji: "🧒", title: "Teach it back", text: "You explain concepts to a curious 12-year-old who keeps asking “but why?”." },
];

export async function renderInterview(el, course, rest) {
  const [sub, arg] = rest;
  if (sub === "session") return session(el, course, arg);
  const [list, mats] = await Promise.all([act("interviews", course.id), act("materials", course.id)]);
  if (!mats.some((m) => m.status === "ready")) { el.innerHTML = noMaterial(course); return; }
  el.innerHTML = `<div class="grid two" style="align-items:start">
    <section class="card" id="setup">
      <h2>Start a mock interview</h2>
      <p class="muted small">Answering out loud or in writing, in your own words, shows what you really understand. Tip: press <kbd>Fn</kbd> twice to dictate your answers with your voice.</p>
      ${needKeyCallout()}
      <div class="stack" style="margin-top:12px">
        <div class="stack" role="radiogroup" aria-label="Interview style">${STYLES.map((s, i) => `<button type="button" class="option" role="radio" data-style="${s.id}" aria-pressed="${i === 0}"><span style="font-size:1.3rem">${s.emoji}</span><span><b>${s.title}</b><br><span class="small muted" style="font-weight:500">${s.text}</span></span></button>`).join("")}</div>
        <div><div class="eyebrow" style="margin-bottom:6px">Topics</div><div id="tp"></div></div>
        <button class="btn primary" id="start" ${state.hasKey ? "" : "disabled"}>Start interview</button>
      </div>
    </section>
    <section class="card">
      <h2>Past interviews</h2>
      ${list.length ? list.map((s) => {
        const g = s.turns.filter((t) => t.grade);
        const avg = g.length ? g.reduce((a, t) => a + t.grade.score, 0) / g.length : null;
        const st = STYLES.find((x) => x.id === s.style) || STYLES[0];
        return `<div class="topic row spread"><div><b>${st.emoji} ${st.title}</b><div class="small muted">${new Date(s.startedAt).toLocaleDateString()} · ${plural(g.length, "answer")}${s.topicIds.length ? " · " + s.topicIds.map((t) => esc(topicName(course, t))).join(", ") : ""}</div></div>
          <div class="row">${avg != null ? `<span class="pill ${avg >= 7.5 ? "good" : avg >= 5 ? "warn" : "bad"}">${avg.toFixed(1)}/10</span>` : ""}<a class="btn small ghost" href="#/course/${course.id}/interview/session/${s.id}">${s.endedAt ? "Review" : "Continue"}</a></div></div>`;
      }).join("") : `<p class="muted">Your interviews will show up here, with your average score, so you can see yourself improve.</p>`}
    </section>
  </div>`;
  let style = "examiner";
  $$("[data-style]", el).forEach((b) => (b.onclick = () => { style = b.dataset.style; $$("[data-style]", el).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
  const getTopics = topicPicker($("#tp", el), course, sub === "new" && arg ? [arg] : []);
  $("#start", el).onclick = async () => {
    const s = await runJob($("#setup", el), { label: "Preparing your first question…", action: "startInterview", payload: { courseId: course.id, style, topicIds: getTopics() } });
    if (s) location.hash = `#/course/${course.id}/interview/session/${s.id}`;
  };
}

async function session(el, course, sid) {
  let s = (await act("interviews", course.id)).find((x) => x.id === sid);
  if (!s) { location.hash = `#/course/${course.id}/interview`; return; }
  const st = STYLES.find((x) => x.id === s.style) || STYLES[0];

  const draw = () => {
    const last = s.turns[s.turns.length - 1];
    const open = !s.endedAt && last && !last.a;
    el.innerHTML = `<div style="max-width:780px">
      <div class="row spread" style="margin-bottom:16px"><a class="link" href="#/course/${course.id}/interview">← All interviews</a><span class="pill">${st.emoji} ${st.title}</span></div>
      <div id="turns">${s.turns.map((t, i) => turnHtml(t, i)).join("")}</div>
      ${s.endedAt ? summaryHtml() : open ? `<form id="af" class="stack">
          <label for="ans" class="sr-only">Your answer</label>
          <textarea id="ans" rows="5" placeholder="Answer in your own words. Explain the why, give an example if you can…"></textarea>
          <div class="row spread"><span class="small muted"><kbd>⌘</kbd>+<kbd>Enter</kbd> to send · <kbd>Fn</kbd> <kbd>Fn</kbd> to dictate</span>
          <div class="row"><button type="button" class="btn ghost" id="end">End & get debrief</button><button class="btn accent">Send answer</button></div></div>
        </form>` : `<div class="row"><button class="btn primary" id="end">End & get debrief</button></div>`}
    </div>`;
    const f = $("#af", el);
    if (f) {
      const t = $("#ans", el);
      try { t.value = sessionStorage.getItem("iv-" + s.id) || ""; } catch {}
      t.oninput = () => { try { sessionStorage.setItem("iv-" + s.id, t.value); } catch {} };
      t.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); f.requestSubmit(); } };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const answer = t.value.trim();
        if (!answer) return toast("Write an answer first, or end the interview.");
        const box = document.createElement("div"); f.replaceWith(box);
        $("#turns", el).lastElementChild.insertAdjacentHTML("beforeend", `<div class="bubble-a">${esc(answer)}</div>`);
        const r = await runJob(box, { label: "Grading your answer…", hint: "You'll get strengths, what to improve and a model answer.", action: "answerInterview", payload: { sessionId: s.id, answer } });
        if (r) { s = r; try { sessionStorage.removeItem("iv-" + s.id); } catch {} draw(); const g = $$(".grade-card", el).pop(); if (g) g.scrollIntoView({ behavior: "smooth", block: "start" }); }
        else draw();
      };
      if (s.turns.length === 1) t.focus();
    }
    const end = $("#end", el);
    if (end) end.onclick = async () => {
      if (!s.turns.some((t) => t.grade) && !(await confirmDialog({ title: "End without answering?", body: "You haven't answered any questions yet, so there's nothing to debrief.", ok: "End", danger: false }))) return;
      const r = await runJob(end.parentElement, { label: "Writing your debrief…", action: "endInterview", payload: { sessionId: s.id } });
      if (r) { s = r; draw(); }
    };
  };

  const turnHtml = (t, i) => `<div class="turn">
    <div class="eyebrow" style="margin-bottom:6px">Question ${i + 1}${t.topicId ? ` · ${esc(topicName(course, t.topicId))}` : ""}</div>
    <div class="bubble-q">${esc(t.q)}</div>
    ${t.a ? `<div class="bubble-a">${esc(t.a)}</div>` : ""}
    ${t.grade ? `<div class="grade-card">
      <div class="row spread"><b>Feedback</b><span class="score-badge pill ${t.grade.score >= 7.5 ? "good" : t.grade.score >= 5 ? "warn" : "bad"}">${t.grade.score}/10</span></div>
      ${t.grade.strengths.length ? `<div class="small" style="margin-top:8px"><b style="color:var(--good)">What was strong</b><ul>${t.grade.strengths.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${t.grade.improvements.length ? `<div class="small"><b style="color:var(--warn)">To improve</b><ul>${t.grade.improvements.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
      ${t.grade.modelAnswer ? `<details><summary>Model answer</summary><div style="margin-top:6px">${md(t.grade.modelAnswer)}</div></details>` : ""}
      ${(t.grade.refs || []).length ? `<div class="row small" style="margin-top:8px;gap:6px"><span class="muted">Sources:</span>${t.grade.refs.map((n) => `<button class="cite" data-cite="${n}">S${n}</button>`).join("")}</div>` : ""}
    </div>` : ""}
  </div>`;

  const summaryHtml = () => {
    const g = s.turns.filter((t) => t.grade);
    const avg = g.length ? g.reduce((a, t) => a + t.grade.score, 0) / g.length : 0;
    return `<section class="card celebrate"><div class="row spread"><h2>Debrief</h2>${g.length ? `<span class="pill ${avg >= 7.5 ? "good" : avg >= 5 ? "warn" : "bad"}">Average ${avg.toFixed(1)}/10</span>` : ""}</div>
      ${s.summary ? `<div style="margin-top:10px">${md(s.summary)}</div>` : `<p class="muted">No answers to review.</p>`}
      <div class="row" style="margin-top:12px"><a class="btn primary" href="#/course/${course.id}/interview">New interview</a><a class="btn ghost" href="#/course/${course.id}/cards">Review flashcards</a></div></section>`;
  };
  draw();
}
