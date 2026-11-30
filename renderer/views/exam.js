// Practice exams: set up, take (optionally timed), get graded with feedback, then turn mistakes into practice.
import { act, esc, $, $$, state, toast, runJob, needKeyCallout, confirmDialog, plural, md } from "../app.js";
import { topicPicker, topicName, noMaterial } from "./course.js";

const LETTERS = "ABCDEF";
const pctClass = (p) => (p >= 75 ? "good" : p >= 45 ? "warn" : "bad");

export async function renderExam(el, course, rest) {
  const [sub, a, b] = rest;
  if (sub === "take") return take(el, course, a);
  if (sub === "result") return result(el, course, a, b);
  const [exams, mats] = await Promise.all([act("exams", course.id), act("materials", course.id)]);
  if (!mats.some((m) => m.status === "ready")) { el.innerHTML = noMaterial(course); return; }
  const hasPast = mats.some((m) => m.kind === "exam" && m.status === "ready");

  el.innerHTML = `<div class="grid two" style="align-items:start">
    <section class="card" id="setup">
      <h2>New practice exam</h2>
      <p class="muted small">Testing yourself is one of the most effective ways to learn, and it's even better when it feels like the real thing.</p>
      ${needKeyCallout()}
      <div class="stack" style="margin-top:12px">
        <div class="grid three" style="gap:10px">
          <label class="field"><span>Multiple choice</span><input type="number" id="mcq" min="0" max="30" value="8"></label>
          <label class="field"><span>Short answer</span><input type="number" id="short" min="0" max="15" value="4"></label>
          <label class="field"><span>Essay / problem</span><input type="number" id="essay" min="0" max="5" value="1"></label>
        </div>
        <div><div class="eyebrow" style="margin-bottom:6px">Difficulty</div><div class="seg" id="diff">${[["easier than the exam (warm-up)", "Warm-up"], ["exam level", "Exam level"], ["harder than the exam (stretch)", "Stretch"]].map(([v, l], i) => `<button type="button" data-v="${v}" aria-pressed="${i === 1}">${l}</button>`).join("")}</div></div>
        <div><div class="eyebrow" style="margin-bottom:6px">Topics</div><div id="tp"></div></div>
        <label class="row" style="gap:8px"><input type="checkbox" id="past" ${hasPast ? "checked" : "disabled"}> <span>Match the style of my past exams${hasPast ? "" : ' <span class="muted small">(mark a file as “Past exam” on Overview to use this)</span>'}</span></label>
        <label class="field"><span>Time limit</span><select id="time"><option value="0">No time limit</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="120">2 hours</option><option value="180">3 hours</option></select><div class="help">A timer adds realistic pressure. You can still submit early.</div></label>
        <button class="btn primary" id="gen" ${state.hasKey ? "" : "disabled"}>Create exam</button>
      </div>
    </section>
    <section class="card">
      <h2>Your exams</h2>
      ${exams.length ? exams.map((x) => {
        const done = x.attempts.filter((t) => t.finishedAt);
        const best = done.length ? Math.max(...done.map((t) => Math.round((t.score / t.max) * 100))) : null;
        return `<div class="topic"><div class="row spread"><div><b>${esc(x.title)}</b><div class="small muted">${plural(x.questions.length, "question")} · ${new Date(x.createdAt).toLocaleDateString()}${done.length ? ` · ${plural(done.length, "attempt")}` : ""}</div></div>${best != null ? `<span class="pill ${pctClass(best)}">Best ${best}%</span>` : ""}</div>
          <div class="row" style="margin-top:8px"><a class="btn small primary" href="#/course/${course.id}/exam/take/${x.id}">${done.length ? "Retake" : "Start"}</a>${done.length ? `<a class="btn small ghost" href="#/course/${course.id}/exam/result/${x.id}/${done[done.length - 1].id}">Last result</a>` : ""}<button class="link small" data-del="${x.id}" style="margin-left:auto;color:var(--muted)">Delete</button></div></div>`;
      }).join("") : `<p class="muted">No exams yet. Create one on the left. Retaking the same exam a few days later is a great way to check what's stuck.</p>`}
    </section>
  </div>`;

  const getTopics = topicPicker($("#tp", el), course);
  $$("#diff button", el).forEach((b) => (b.onclick = () => $$("#diff button", el).forEach((x) => x.setAttribute("aria-pressed", x === b))));
  $$("[data-del]", el).forEach((b) => (b.onclick = async () => { if (await confirmDialog({ title: "Delete this exam?", body: "Its questions and your attempts will be removed. Your progress stats keep the scores." })) { await act("deleteExam", b.dataset.del); renderExam(el, course, []); } }));
  $("#gen", el).onclick = async () => {
    const n = (id) => Math.max(0, Number($(`#${id}`, el).value) || 0);
    const cfg = { mcq: n("mcq"), short: n("short"), essay: n("essay"), difficulty: $("#diff [aria-pressed=true]", el).dataset.v, topicIds: getTopics(), usePast: $("#past", el).checked, minutes: Number($("#time", el).value) };
    if (!cfg.mcq && !cfg.short && !cfg.essay) return toast("Add at least one question.", { bad: true });
    const ex = await runJob($("#setup", el), { label: "Writing your exam…", hint: "Bigger exams take up to 2 minutes. Good time to grab some water.", action: "generateExam", payload: { courseId: course.id, cfg } });
    if (ex) location.hash = `#/course/${course.id}/exam/take/${ex.id}`;
  };
}

// ------------------------------------------------------------------ taking an exam
async function take(el, course, examId) {
  const ex = (await act("exams", course.id)).find((x) => x.id === examId);
  if (!ex) { location.hash = `#/course/${course.id}/exam`; return; }
  const answers = {}, confidence = {};
  const startedAt = Date.now();
  const limit = (ex.cfg.minutes || 0) * 60_000;
  const draftKey = `exam-draft-${ex.id}`;
  try { const d = JSON.parse(localStorage.getItem(draftKey) || "null"); if (d) { Object.assign(answers, d.answers); Object.assign(confidence, d.confidence); } } catch {}
  const saveDraft = () => { try { localStorage.setItem(draftKey, JSON.stringify({ answers, confidence })); } catch {} };

  el.innerHTML = `<div class="exam-layout">
    <div class="stack">
      <div><h2>${esc(ex.title)}</h2><p class="muted small">${plural(ex.questions.length, "question")} · ${ex.questions.reduce((a, q) => a + q.points, 0)} points. After each answer, mark whether you're sure: comparing that with your results trains you to know what you know.</p></div>
      ${ex.questions.map((q, i) => `<section class="card question" id="${q.id}">
        <div class="qhead"><span class="eyebrow">Question ${i + 1} · ${q.type === "mcq" ? "Multiple choice" : q.type === "short" ? "Short answer" : "Essay"}</span><span class="small muted">${plural(q.points, "point")}</span></div>
        <div class="prompt">${esc(q.prompt)}</div>
        <div style="margin-top:12px">${q.type === "mcq"
          ? `<div class="options" role="radiogroup">${q.options.map((o, j) => `<button type="button" class="option" role="radio" data-q="${q.id}" data-j="${j}" aria-pressed="${answers[q.id] === j}"><span class="letter">${LETTERS[j]}</span><span>${esc(o)}</span></button>`).join("")}</div>`
          : `<textarea data-q="${q.id}" rows="${q.type === "essay" ? 9 : 4}" placeholder="Your answer…" aria-label="Answer to question ${i + 1}">${esc(answers[q.id] || "")}</textarea>`}</div>
        <div class="conf"><span>How sure are you?</span><div class="seg" data-conf="${q.id}"><button type="button" data-v="sure" aria-pressed="${confidence[q.id] === "sure"}">Sure</button><button type="button" data-v="unsure" aria-pressed="${confidence[q.id] === "unsure"}">Unsure</button></div></div>
      </section>`).join("")}
      <div class="row" id="submit-row"><button class="btn primary big" id="submit">Submit for grading</button><a class="link" href="#/course/${course.id}/exam">Leave (your answers are kept)</a></div>
    </div>
    <aside class="exam-nav card">
      ${limit ? `<div class="eyebrow">Time left</div><div class="timer" id="timer"></div><hr>` : ""}
      <div class="eyebrow" style="margin-bottom:8px">Questions</div>
      <div class="qnav">${ex.questions.map((q, i) => `<a href="#" data-jump="${q.id}" aria-label="Go to question ${i + 1}">${i + 1}</a>`).join("")}</div>
      <p class="small muted" style="margin-top:12px" id="answered"></p>
    </aside>
  </div>`;

  const updateNav = () => {
    $$("[data-jump]", el).forEach((a) => { const v = answers[a.dataset.jump]; a.classList.toggle("done", v != null && String(v).trim() !== ""); });
    const n = ex.questions.filter((q) => answers[q.id] != null && String(answers[q.id]).trim() !== "").length;
    $("#answered", el).textContent = `${n} of ${ex.questions.length} answered`;
  };
  $$("[data-jump]", el).forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.getElementById(a.dataset.jump).scrollIntoView({ behavior: "smooth" }); }));
  $$(".option[data-q]", el).forEach((b) => (b.onclick = () => {
    answers[b.dataset.q] = Number(b.dataset.j);
    $$(`.option[data-q="${b.dataset.q}"]`, el).forEach((x) => x.setAttribute("aria-pressed", x === b));
    saveDraft(); updateNav();
  }));
  $$("textarea[data-q]", el).forEach((t) => (t.oninput = () => { answers[t.dataset.q] = t.value; saveDraft(); updateNav(); }));
  $$("[data-conf]", el).forEach((s) => $$("button", s).forEach((b) => (b.onclick = () => { confidence[s.dataset.conf] = b.dataset.v; $$("button", s).forEach((x) => x.setAttribute("aria-pressed", x === b)); saveDraft(); })));
  updateNav();

  let timer = null;
  if (limit) {
    const end = startedAt + limit;
    const tick = () => {
      if (!document.body.contains(el)) return clearInterval(timer);
      const left = Math.max(0, end - Date.now());
      const t = $("#timer", el); if (!t) return;
      t.textContent = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
      t.classList.toggle("low", left < 5 * 60_000);
      if (left <= 0) { clearInterval(timer); toast("Time's up! Submitting your answers."); submit(true); }
    };
    tick(); timer = setInterval(tick, 1000);
  }

  const submit = async (force) => {
    const missing = ex.questions.filter((q) => answers[q.id] == null || String(answers[q.id]).trim() === "").length;
    if (!force && missing && !(await confirmDialog({ title: `${plural(missing, "question")} unanswered`, body: "Unanswered questions score zero. Submit anyway?", ok: "Submit", danger: false }))) return;
    clearInterval(timer);
    const r = await runJob($("#submit-row", el), { label: "Grading your answers…", hint: "Multiple choice is instant; written answers are graded against the rubric.", action: "submitExam", payload: { examId: ex.id, answers, confidence, startedAt } });
    if (r) { localStorage.removeItem(draftKey); location.hash = `#/course/${course.id}/exam/result/${ex.id}/${r.attempt.id}`; }
  };
  $("#submit", el).onclick = () => submit(false);
}

// ------------------------------------------------------------------ results
async function result(el, course, examId, attemptId) {
  const ex = (await act("exams", course.id)).find((x) => x.id === examId);
  const at = ex && ex.attempts.find((t) => t.id === attemptId);
  if (!at) { location.hash = `#/course/${course.id}/exam`; return; }
  const pct = Math.round((at.score / at.max) * 100);
  const mins = Math.round((at.finishedAt - at.startedAt) / 60000);
  // Per-topic breakdown, so the next step is obvious.
  const byTopic = {};
  ex.questions.forEach((q) => { const k = q.topicId || "_"; byTopic[k] = byTopic[k] || { s: 0, m: 0 }; byTopic[k].s += (at.results[q.id] || {}).score || 0; byTopic[k].m += q.points; });
  const weak = Object.entries(byTopic).filter(([k, v]) => k !== "_" && v.s / v.m < 0.7).map(([k]) => k);
  const sureWrong = ex.questions.filter((q) => at.confidence[q.id] === "sure" && ((at.results[q.id] || {}).score || 0) / q.points < 0.6);
  const r = 52, C = 2 * Math.PI * r;

  el.innerHTML = `<div class="exam-layout">
    <div class="stack">
      <section class="card row" style="gap:24px;align-items:center">
        <svg class="score-ring ring" viewBox="0 0 120 120" role="img" aria-label="Score ${pct} percent"><circle class="bg" cx="60" cy="60" r="${r}"/><circle class="fg" cx="60" cy="60" r="${r}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}"/></svg>
        <div style="flex:1"><div class="big-num">${pct}%</div><div class="muted">${+at.score.toFixed(1)} of ${at.max} points · ${mins} min</div>
          <p style="margin-top:8px">${pct >= 85 ? "Excellent work. Retake it in a few days to make it stick." : pct >= 60 ? "Solid. Look at the feedback below and focus on the topics you lost points on." : "A great baseline: now you know exactly what to work on. Every mistake below is a learning opportunity."}</p></div>
      </section>
      ${sureWrong.length ? `<div class="callout warn"><span class="ico">🎯</span><div><b>${plural(sureWrong.length, "answer")} you were sure about ${sureWrong.length === 1 ? "was" : "were"} wrong.</b><div class="small">These are the most valuable to review: confident mistakes tend to repeat on the real exam.</div></div></div>` : ""}
      ${Object.keys(byTopic).length > 1 && course.topics ? `<section class="card"><h3>By topic</h3>${Object.entries(byTopic).filter(([k]) => k !== "_").map(([k, v]) => { const p = Math.round((v.s / v.m) * 100); return `<div class="mastery-row"><span>${esc(topicName(course, k))}</span><div class="meter"><i style="width:${p}%"></i></div><span class="tnum small">${p}%</span></div>`; }).join("")}
        ${weak.length ? `<div class="row" style="margin-top:12px"><a class="btn small primary" href="#/course/${course.id}/cards/new/${weak[0]}">Make flashcards for weak topics</a><a class="btn small ghost" href="#/course/${course.id}/interview/new/${weak[0]}">Practise with an interview</a></div>` : ""}</section>` : ""}
      ${ex.questions.map((q, i) => {
        const res = at.results[q.id] || { score: 0 };
        const p = res.score / q.points;
        const ans = at.answers[q.id];
        return `<section class="card question" id="${q.id}">
          <div class="qhead"><span class="eyebrow">Question ${i + 1}${q.topicId ? ` · ${esc(topicName(course, q.topicId))}` : ""}</span><span class="pill ${pctClass(p * 100)}">${+res.score.toFixed(1)} / ${q.points}</span></div>
          <div class="prompt">${esc(q.prompt)}</div>
          ${q.type === "mcq" ? `<div class="options" style="margin-top:12px">${q.options.map((o, j) => `<div class="option ${j === q.answerIndex ? "right" : j === ans ? "wrong" : ""}"><span class="letter">${LETTERS[j]}</span><span>${esc(o)}</span></div>`).join("")}</div>`
            : `<div class="feedback"><span class="eyebrow">Your answer</span><div style="white-space:pre-wrap">${esc(ans || "(no answer)")}</div></div>`}
          ${res.feedback ? `<div style="margin-top:12px">${md(res.feedback)}</div>` : ""}
          ${(res.missing || []).length ? `<div class="small"><b>Missing:</b><ul style="margin:4px 0">${res.missing.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></div>` : ""}
          ${q.type !== "mcq" && q.modelAnswer ? `<details style="margin-top:8px"><summary>Model answer</summary><div style="margin-top:6px">${md(q.modelAnswer)}</div></details>` : ""}
          ${at.confidence[q.id] ? `<div class="small muted" style="margin-top:8px">You were ${at.confidence[q.id]}.</div>` : ""}
          ${(q.refs || []).length ? `<div class="row small" style="margin-top:8px;gap:6px"><span class="muted">Read more:</span>${q.refs.map((n) => `<button class="cite" data-cite="${n}">S${n}</button>`).join("")}</div>` : ""}
        </section>`;
      }).join("")}
    </div>
    <aside class="exam-nav card">
      <div class="eyebrow" style="margin-bottom:8px">Questions</div>
      <div class="qnav">${ex.questions.map((q, i) => { const p = ((at.results[q.id] || {}).score || 0) / q.points; return `<a href="#" data-jump="${q.id}" class="${p >= 0.99 ? "good" : p > 0 ? "part" : "bad"}" aria-label="Question ${i + 1}">${i + 1}</a>`; }).join("")}</div>
      <hr><div class="stack"><a class="btn small primary" href="#/course/${course.id}/exam/take/${ex.id}">Retake</a><a class="btn small ghost" href="#/course/${course.id}/exam">All exams</a></div>
    </aside>
  </div>`;
  $$("[data-jump]", el).forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.getElementById(a.dataset.jump).scrollIntoView({ behavior: "smooth" }); }));
}
