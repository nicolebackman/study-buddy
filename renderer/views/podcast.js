// Podcasts: plan a themed series from the material, then hand each episode to NotebookLM to voice.
import { act, esc, $, $$, state, toast, runJob, needKeyCallout, confirmDialog, plural, md } from "../app.js";
import { topicName, noMaterial } from "./course.js";

const NOTEBOOKLM = "https://notebooklm.google.com/";

export async function renderPodcast(el, course) {
  const [plan, mats] = await Promise.all([act("podcasts", course.id), act("materials", course.id)]);
  if (!mats.some((m) => m.status === "ready")) { el.innerHTML = noMaterial(course); return; }
  if (!plan) return setup(el, course);

  const done = plan.episodes.filter((e) => e.listened).length;
  el.innerHTML = `<div class="stack">
    <div class="row spread"><div><h2>Your series: ${plural(plan.episodes.length, "episode")}</h2><div class="muted small">~${plan.minutes} min each · ${done} of ${plan.episodes.length} listened</div></div>
      <button class="btn small ghost" id="replan">Plan a new series</button></div>
    <div class="progress"><i style="width:${(done / plan.episodes.length) * 100}%"></i></div>
    <details class="card flat"><summary>How the NotebookLM handoff works</summary>
      <ol class="steps"><li><div><b>Prepare an episode here.</b> Study Buddy picks the passages for that theme and writes a focused brief.</div></li>
      <li><div><b>Export the source file</b> and upload it to a new notebook in NotebookLM.</div></li>
      <li><div>In NotebookLM, open <b>Audio Overview → Customize</b>, paste the prompt, and generate. You can download the audio for your phone.</div></li>
      <li><div>Mark the episode as listened, then answer the recall questions to lock it in.</div></li></ol>
      <p class="small muted">One file per episode keeps each one in depth and on theme, instead of one shallow overview of everything.</p>
    </details>
    ${plan.episodes.map((ep, i) => episodeHtml(course, ep, i)).join("")}
  </div>`;

  $("#replan", el).onclick = async () => { if (await confirmDialog({ title: "Plan a new series?", body: "This replaces the current episode list and any prepared episodes.", ok: "Replace", danger: false })) setup(el, course); };
  $$("[data-make]", el).forEach((b) => (b.onclick = async () => {
    const box = b.closest("[data-box]");
    const ep = await runJob(box, { label: "Preparing this episode…", hint: "Writing the NotebookLM prompt, an outline and a full script. About a minute.", action: "makeEpisode", payload: { courseId: course.id, episodeId: b.dataset.make } });
    if (ep) { toast("Episode ready"); renderPodcast(el, course); }
  }));
  $$("[data-copy]", el).forEach((b) => (b.onclick = async () => { const ep = plan.episodes.find((e) => e.id === b.dataset.copy); await act("copy", ep.content.notebookPrompt); toast("Prompt copied. Paste it into NotebookLM's Customize box."); }));
  $$("[data-export]", el).forEach((b) => (b.onclick = async () => { const p = await act("exportEpisode", { courseId: course.id, episodeId: b.dataset.export }); if (p) toast("Source file saved"); }));
  $$("[data-open-nlm]", el).forEach((b) => (b.onclick = () => act("openExternal", NOTEBOOKLM)));
  $$("[data-listened]", el).forEach((c) => (c.onchange = async () => { await act("markListened", { courseId: course.id, episodeId: c.dataset.listened, listened: c.checked }); if (c.checked) toast("Nice! Try the recall questions while it's fresh."); renderPodcast(el, course); }));
  $$("[data-copyscript]", el).forEach((b) => (b.onclick = async () => { const ep = plan.episodes.find((e) => e.id === b.dataset.copyscript); await act("copy", ep.content.script); toast("Script copied"); }));
}

function episodeHtml(course, ep, i) {
  const c = ep.content;
  return `<section class="card episode ${ep.listened ? "listened" : ""}">
    <div class="ep-num" aria-hidden="true">${ep.listened ? "✓" : i + 1}</div>
    <div>
      <div class="eyebrow">Episode ${i + 1}${ep.topicIds.length ? " · " + ep.topicIds.map((t) => esc(topicName(course, t))).filter(Boolean).join(", ") : ""}</div>
      <h3 style="margin-top:2px">${esc(ep.title)}</h3>
      <p class="small" style="margin-top:4px">${esc(ep.angle)}</p>
      ${ep.goals.length ? `<details><summary class="small">Learning goals</summary><ul class="small">${ep.goals.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></details>` : ""}
      <div data-box style="margin-top:12px">
      ${!c ? `<button class="btn small primary" data-make="${ep.id}" ${state.hasKey ? "" : "disabled"}>Prepare episode</button>` : `
        <ol class="steps">
          <li><div><button class="btn small primary" data-export="${ep.id}">Export source file (.md)</button> <span class="small muted">${plural(c.refs.length, "passage")} from your material</span></div></li>
          <li><div><button class="btn small ghost" data-open-nlm>Open NotebookLM ↗</button> <span class="small muted">New notebook → add the file as a source</span></div></li>
          <li><div><div class="row spread"><b class="small">Audio Overview → Customize, then paste:</b><button class="btn small ghost" data-copy="${ep.id}">Copy prompt</button></div><div class="prompt-box" style="margin-top:6px">${esc(c.notebookPrompt)}</div></div></li>
        </ol>
        <label class="row" style="gap:8px;margin-top:4px"><input type="checkbox" data-listened="${ep.id}" ${ep.listened ? "checked" : ""}> I've listened to this episode</label>
        ${c.recall.length ? `<details style="margin-top:10px" ${ep.listened ? "open" : ""}><summary>Recall questions</summary><ol class="small">${c.recall.map((q) => `<li>${esc(q)}</li>`).join("")}</ol><p class="small muted">Answer from memory first, then check with the Ask tab.</p></details>` : ""}
        ${c.outline.length ? `<details style="margin-top:6px"><summary>Outline</summary>${c.outline.map((s) => `<div class="small" style="margin-top:6px"><b>${esc(s.segment)}</b><ul style="margin:2px 0">${s.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></div>`).join("")}</details>` : ""}
        ${c.script ? `<details style="margin-top:6px"><summary>Full script (read it, or paste into any text-to-speech tool)</summary><div class="row" style="margin:8px 0"><button class="btn small ghost" data-copyscript="${ep.id}">Copy script</button></div><div class="script">${esc(c.script)}</div></details>` : ""}
      `}
      </div>
    </div>
  </section>`;
}

function setup(el, course) {
  el.innerHTML = `<div class="grid two" style="align-items:start">
    <section class="card" id="setup">
      <h2>Plan a podcast series</h2>
      <p class="muted small">Study Buddy splits your material into themed episodes, each deep enough to stand on its own, in a sensible order. More material means more episodes.</p>
      ${needKeyCallout()}
      <div class="stack" style="margin-top:12px">
        <div><div class="eyebrow" style="margin-bottom:6px">Episode length</div><div class="seg" id="len">${[10, 15, 20, 30].map((m) => `<button type="button" data-v="${m}" aria-pressed="${m === 15}">${m} min</button>`).join("")}</div></div>
        <button class="btn primary" id="plan" ${state.hasKey ? "" : "disabled"}>Plan my series</button>
      </div>
    </section>
    <section class="card tinted">
      <h3>Why podcasts?</h3>
      <p class="small">Hearing the material explained conversationally gives you a second route into it, and fits into walks, commutes and chores. It works best <i>alongside</i> active practice: after each episode, answer the recall questions.</p>
      <h3 style="margin-top:12px">Voices by NotebookLM</h3>
      <p class="small">Google's NotebookLM turns sources into natural two-host audio. It has no public connection for apps, so Study Buddy prepares everything and you paste it in: about a minute per episode.</p>
    </section>
  </div>`;
  $$("#len button", el).forEach((b) => (b.onclick = () => $$("#len button", el).forEach((x) => x.setAttribute("aria-pressed", x === b))));
  $("#plan", el).onclick = async () => {
    const minutes = Number($("#len [aria-pressed=true]", el).dataset.v);
    const p = await runJob($("#setup", el), { label: "Planning episodes…", hint: "Grouping your material into themes. About 30–60 seconds.", action: "planPodcasts", payload: { courseId: course.id, minutes } });
    if (p) { toast(`Planned ${plural(p.episodes.length, "episode")}`); renderPodcast(el, course); }
  };
}
