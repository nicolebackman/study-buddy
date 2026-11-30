// Ask: an open chat answered from the course material, with every claim linked to its source.
import { act, esc, $, $$, state, md, toast, needKeyCallout, confirmDialog } from "../app.js";
import { noMaterial } from "./course.js";

export async function renderAsk(el, course) {
  const [mats, history] = await Promise.all([act("materials", course.id), act("chatHistory", course.id)]);
  if (!mats.some((m) => m.status === "ready")) { el.innerHTML = noMaterial(course); return; }
  const suggestions = (course.topics || []).slice(0, 4).map((t) => `Explain ${t.title} simply, with an example`);
  if (!suggestions.length) suggestions.push("Summarize the main ideas of my material", "What are the key terms I need to know?");
  suggestions.push("What would likely come up on the exam?");

  el.innerHTML = `<div class="chat">
    ${needKeyCallout()}
    <div class="chat-log" id="log" aria-live="polite"></div>
    <div id="sugg" class="chips" style="margin-bottom:10px"></div>
    <form class="composer" id="form">
      <label for="q" class="sr-only">Your question</label>
      <textarea id="q" rows="1" placeholder="Ask anything about ${esc(course.name)}…" ${state.hasKey ? "" : "disabled"}></textarea>
      <button class="btn accent" type="submit" id="send" ${state.hasKey ? "" : "disabled"}>Ask</button>
    </form>
    <div class="row spread small muted" style="margin-top:6px"><span>Answers cite your material like <span class="cite" style="pointer-events:none">S12</span>. Click one to see the exact passage. <kbd>Enter</kbd> sends, <kbd>Shift</kbd>+<kbd>Enter</kbd> new line.</span>${history.length ? '<button class="link small" id="clear">Clear chat</button>' : ""}</div>
  </div>`;

  const log = $("#log", el), q = $("#q", el);
  const draw = (hist) => {
    log.innerHTML = hist.length ? hist.map(msgHtml).join("") :
      `<div class="empty"><div class="big-ico">💬</div><h2>Ask your material anything</h2><p>Answers come from your uploaded files, with links to the page each point came from. If something isn't in your material, Study Buddy says so.</p></div>`;
    log.scrollTop = log.scrollHeight;
  };
  draw(history);
  $("#sugg", el).innerHTML = history.length ? "" : suggestions.map((s) => `<button class="chip" type="button">${esc(s)}</button>`).join("");
  $$("#sugg .chip", el).forEach((b) => (b.onclick = () => { q.value = b.textContent; send(); }));

  const grow = () => { q.style.height = "auto"; q.style.height = Math.min(180, q.scrollHeight) + "px"; };
  q.addEventListener("input", grow);
  q.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $("#form", el).onsubmit = (e) => { e.preventDefault(); send(); };
  const clear = $("#clear", el);
  if (clear) clear.onclick = async () => { if (await confirmDialog({ title: "Clear this chat?", body: "Your questions and answers for this course will be removed.", ok: "Clear" })) { await act("clearChat", course.id); renderAsk(el, course); } };

  let busy = false, hist = history.slice();
  async function send() {
    const text = q.value.trim();
    if (!text || busy || !state.hasKey) return;
    busy = true; $("#send", el).disabled = true; $("#sugg", el).innerHTML = "";
    q.value = ""; grow();
    hist.push({ role: "user", text });
    draw(hist);
    log.insertAdjacentHTML("beforeend", `<div class="msg assistant" id="pending"><div class="typing" aria-label="Thinking"><span></span><span></span><span></span></div><div class="small muted" style="margin-top:6px">Searching your material…</div></div>`);
    log.scrollTop = log.scrollHeight;
    const r = await act("ask", { courseId: course.id, question: text, jobId: "ask" });
    busy = false; $("#send", el).disabled = false;
    if (!r.ok) { hist.pop(); draw(hist); q.value = text; grow(); toast(r.error, { bad: true, ms: 7000 }); return; }
    hist.push({ role: "assistant", text: r.value.text, sources: r.value.sources });
    draw(hist);
    // Load file names for the source chips.
    await fillSources(log, course.id);
    q.focus();
  }
  fillSources(log, course.id);
  q.focus();
}

function msgHtml(m) {
  if (m.role === "user") return `<div class="msg user">${esc(m.text)}</div>`;
  const src = (m.sources || []).length ? `<div class="sources"><span class="eyebrow">Sources</span>${m.sources.map((n) => `<button class="src-chip" data-cite="${n}" data-fill="${n}"><b>S${n}</b></button>`).join("")}</div>` : "";
  return `<div class="msg assistant">${md(m.text)}${src}</div>`;
}

const nameCache = new Map();
async function fillSources(root, courseId) {
  for (const b of $$("[data-fill]", root)) {
    const n = Number(b.dataset.fill), k = courseId + ":" + n;
    if (!nameCache.has(k)) { const p = await act("passage", { courseId, n }); nameCache.set(k, p ? `${p.file} · ${p.label}` : "removed"); }
    b.innerHTML = `<b>S${n}</b> ${esc(nameCache.get(k))}`;
    b.removeAttribute("data-fill");
  }
}
