// Flashcards with spaced repetition, plus two quick games built from the same cards.
import { act, esc, $, $$, state, toast, runJob, needKeyCallout, modal, plural, refreshSidebar, md } from "../app.js";
import { topicPicker, topicName, noMaterial } from "./course.js";

const fmt = (ms) => { const m = ms / 60000; if (m < 60) return "<1 h"; const h = m / 60; if (h < 24) return `${Math.round(h)} h`; const d = h / 24; if (d < 30) return `${Math.round(d)} d`; return `${Math.round(d / 30)} mo`; };

export async function renderCards(el, course, rest) {
  const [sub, arg] = rest;
  if (sub === "review" || sub === "cram") return review(el, course, sub === "cram");
  if (sub === "match") return matchGame(el, course);
  if (sub === "speed") return speedRound(el, course);
  const [cards, mats] = await Promise.all([act("cards", course.id), act("materials", course.id)]);
  if (!mats.some((m) => m.status === "ready") && !cards.length) { el.innerHTML = noMaterial(course); return; }
  const now = Date.now();
  const due = cards.filter((k) => k.reps && k.due <= now).length, fresh = cards.filter((k) => !k.reps).length;
  const todayQueue = due + Math.min(fresh, state.settings.newCardsPerDay);
  const learning = cards.filter((k) => k.reps && k.interval < 21).length, mature = cards.filter((k) => k.interval >= 21).length;

  el.innerHTML = `<div class="stack">
    ${cards.length ? `<div class="grid two" style="align-items:stretch">
      <div class="card">
        <div class="eyebrow">Today</div>
        <div class="row" style="gap:28px;margin:10px 0 16px">
          <div class="stat"><span class="v">${due}</span><span class="l">due for review</span></div>
          <div class="stat"><span class="v">${Math.min(fresh, state.settings.newCardsPerDay)}</span><span class="l">new</span></div>
          <div class="stat"><span class="v">${learning}</span><span class="l">learning</span></div>
          <div class="stat"><span class="v">${mature}</span><span class="l">mastered</span></div>
        </div>
        <div class="row">
          ${todayQueue ? `<a class="btn accent big" href="#/course/${course.id}/cards/review">Study ${todayQueue} card${todayQueue === 1 ? "" : "s"}</a>` : `<span class="pill good">✓ All caught up for today</span>`}
          <a class="btn ghost" href="#/course/${course.id}/cards/cram" title="Go through every card now, e.g. the night before an exam">Cram all ${cards.length}</a>
        </div>
        <p class="small muted" style="margin-top:12px">Cards come back just before you'd forget them: a few minutes for misses, days to months for cards you know. Short daily sessions beat long ones.</p>
      </div>
      <div class="card">
        <div class="eyebrow">Games</div>
        <div class="stack" style="margin-top:10px">
          <a class="mode-card flat" style="box-shadow:none;border:1.5px solid var(--line)" href="#/course/${course.id}/cards/match"><b>🧩 Match</b><span class="small muted">Pair 6 terms with their answers against the clock.</span></a>
          <a class="mode-card flat" style="box-shadow:none;border:1.5px solid var(--line)" href="#/course/${course.id}/cards/speed"><b>⚡ Speed round</b><span class="small muted">60 seconds of multiple choice. Build a streak for bonus points.</span></a>
        </div>
      </div>
    </div>` : ""}
    <section class="card" id="gen">
      <h2>${cards.length ? "Make more flashcards" : "Make your first flashcards"}</h2>
      <p class="muted small">The AI writes one-idea-per-card questions from your material. You can edit or delete any card afterwards.</p>
      ${needKeyCallout()}
      <div class="stack" style="margin-top:12px">
        <div><div class="eyebrow" style="margin-bottom:6px">Topics</div><div id="tp"></div></div>
        <div class="row" style="gap:24px">
          <div><div class="eyebrow" style="margin-bottom:6px">How many</div><div class="seg" id="count">${[10, 20, 30].map((n) => `<button type="button" data-v="${n}" aria-pressed="${n === 20}">${n}</button>`).join("")}</div></div>
          <div><div class="eyebrow" style="margin-bottom:6px">Kind of cards</div><div class="seg" id="style">${[["mixed", "Mixed"], ["definitions", "Key terms"], ["concepts", "Why & how"], ["application", "Apply it"]].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === "mixed"}">${l}</button>`).join("")}</div></div>
        </div>
        <div class="row"><button class="btn primary" id="make" ${state.hasKey ? "" : "disabled"}>Generate flashcards</button><button class="btn ghost" id="own">Write my own card</button></div>
      </div>
    </section>
    ${cards.length ? `<section class="card"><div class="row spread"><h2>All cards <span class="muted small">(${cards.length})</span></h2><input type="search" id="find" placeholder="Search cards" style="max-width:260px" aria-label="Search cards"></div><div class="card-list" id="list" style="margin-top:8px"></div></section>` : ""}
  </div>`;

  const getTopics = topicPicker($("#tp", el), course, arg ? [arg] : []);
  const segVal = (id) => $(`#${id} [aria-pressed="true"]`, el).dataset.v;
  $$(".seg", el).forEach((s) => $$("button", s).forEach((b) => (b.onclick = () => $$("button", s).forEach((x) => x.setAttribute("aria-pressed", x === b)))));
  $("#make", el).onclick = async () => {
    const box = $("#gen", el);
    const made = await runJob(box, { label: "Writing flashcards from your material…", hint: "About 20–40 seconds.", action: "generateCards", payload: { courseId: course.id, topicIds: getTopics(), count: Number(segVal("count")), style: segVal("style") } });
    if (made) { toast(`${plural(made.length, "new card")} added`); refreshSidebar(); location.hash = `#/course/${course.id}/cards`; renderCards(el, course, []); }
  };
  $("#own", el).onclick = () => editCard(course, null, () => renderCards(el, course, []));
  if (arg) $("#gen", el).scrollIntoView({ block: "center" });

  const list = $("#list", el);
  if (list) {
    const draw = (filter) => {
      const f = (filter || "").toLowerCase();
      const shown = cards.filter((k) => !f || (k.front + " " + k.back).toLowerCase().includes(f));
      list.innerHTML = shown.map((k) => `<div class="card-item"><div><div class="f">${esc(k.front)}</div><div class="small muted">${esc(topicName(course, k.topicId))}${k.reps ? ` · next in ${fmt(Math.max(0, k.due - now))}` : " · new"}</div></div><div class="b">${esc(k.back)}</div>
        <div class="row" style="gap:2px;flex-wrap:nowrap">${(k.refs || []).length ? `<button class="icon-btn" data-cite="${k.refs[0]}" title="Show source" aria-label="Show source">↗</button>` : ""}<button class="icon-btn" data-edit="${k.id}" aria-label="Edit card">✎</button><button class="icon-btn" data-del="${k.id}" aria-label="Delete card">✕</button></div></div>`).join("") || `<p class="muted">No cards match.</p>`;
      $$("[data-edit]", list).forEach((b) => (b.onclick = () => editCard(course, cards.find((k) => k.id === b.dataset.edit), () => renderCards(el, course, []))));
      $$("[data-del]", list).forEach((b) => (b.onclick = async () => {
        const removed = await act("deleteCards", [b.dataset.del]);
        toast("Card deleted", { undo: async () => { await act("restoreCards", removed); renderCards(el, course, []); } });
        renderCards(el, course, []);
      }));
    };
    draw();
    $("#find", el).oninput = (e) => draw(e.target.value);
  }
}

function editCard(course, card, done) {
  modal(`<h2>${card ? "Edit card" : "New card"}</h2>
    <form id="cf" class="stack" style="margin-top:12px">
      <label class="field"><span>Question (front)</span><textarea id="cf-f" rows="3" required autofocus>${esc(card ? card.front : "")}</textarea></label>
      <label class="field"><span>Answer (back)</span><textarea id="cf-b" rows="3" required>${esc(card ? card.back : "")}</textarea><div class="help">Tip: keep it to one idea. Short answers are easier to recall reliably.</div></label>
      <label class="field"><span>Hint (optional)</span><input type="text" id="cf-h" value="${esc(card ? card.hint : "")}"></label>
      ${course.topics ? `<label class="field"><span>Topic</span><select id="cf-t"><option value="">None</option>${course.topics.map((t) => `<option value="${t.id}" ${card && card.topicId === t.id ? "selected" : ""}>${esc(t.title)}</option>`).join("")}</select></label>` : ""}
      <div class="actions"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">Save card</button></div>
    </form>`, { onOpen: (box, close) => {
    $("#cf", box).onsubmit = async (e) => {
      e.preventDefault();
      const t = $("#cf-t", box);
      await act("saveCard", { id: card && card.id, courseId: course.id, front: $("#cf-f", box).value.trim(), back: $("#cf-b", box).value.trim(), hint: $("#cf-h", box).value.trim(), topicId: t ? t.value || null : null });
      close(); toast("Card saved"); refreshSidebar(); done();
    };
  } });
}

// ------------------------------------------------------------------ review session
async function review(el, course, cram) {
  const queue = await act("reviewQueue", { courseId: course.id, cram });
  if (!queue.length) { el.innerHTML = `<div class="card empty"><div class="big-ico">✓</div><h2>Nothing to review right now</h2><p>Come back later, or make more cards.</p><a class="btn primary" href="#/course/${course.id}/cards">Back to flashcards</a></div>`; return; }
  let i = 0, flipped = false, shownAt = Date.now(), typed = false;
  const total = queue.length, tally = [0, 0, 0, 0];
  const again = [];

  const draw = () => {
    const k = queue[i];
    flipped = false; shownAt = Date.now();
    el.innerHTML = `<div class="study">
      <div class="row spread"><a class="link" href="#/course/${course.id}/cards">← End session</a><span class="small muted tnum">${Math.min(i + 1, queue.length)} / ${queue.length}</span></div>
      <div class="progress" style="margin-top:10px" role="progressbar" aria-valuenow="${i}" aria-valuemax="${queue.length}"><i style="width:${(i / queue.length) * 100}%"></i></div>
      <div class="flash" id="flash" tabindex="0" aria-live="polite">
        <div class="flash-inner">
          <div class="flash-face front"><div class="corner"><span class="eyebrow">${esc(topicName(course, k.topicId)) || "Question"}</span>${k.reps ? "" : '<span class="pill violet">New</span>'}</div><div class="q">${esc(k.front)}</div>${k.hint ? `<button class="link small" id="hint" style="margin-top:16px">Show hint</button>` : ""}</div>
          <div class="flash-face back"><div class="corner"><span class="eyebrow">Answer</span>${(k.refs || []).length ? `<button class="link small" data-cite="${k.refs[0]}">Source ↗</button>` : ""}</div><div class="a">${md(k.back, { cites: false })}</div></div>
        </div>
      </div>
      <div id="controls"></div>
    </div>`;
    if (typed) controlsType(); else controlsFront();
    $("#flash", el).onclick = (e) => { if (e.target.closest("button")) return; if (!flipped) flip(); };
    const h = $("#hint", el); if (h) h.onclick = (e) => { e.stopPropagation(); h.outerHTML = `<div class="muted" style="margin-top:16px">💡 ${esc(k.hint)}</div>`; };
  };
  const controlsFront = () => {
    $("#controls", el).innerHTML = `<div class="row" style="justify-content:center"><button class="btn primary big" id="show">Show answer <kbd style="margin-left:6px">Space</kbd></button><button class="btn ghost" id="typeit" title="Typing your answer first makes you actually retrieve it">Type my answer first</button></div>
      <p class="small muted" style="text-align:center;margin-top:10px">Try to answer in your head before you flip. The effort of recalling is what builds memory.</p>`;
    $("#show", el).onclick = flip;
    $("#typeit", el).onclick = () => { typed = true; controlsType(); };
  };
  const controlsType = () => {
    $("#controls", el).innerHTML = `<form id="tf" class="stack"><textarea id="mine" rows="2" placeholder="Type what you remember…" aria-label="Your answer"></textarea><div class="row" style="justify-content:center"><button class="btn primary">Check <kbd style="margin-left:6px">⌘ Enter</kbd></button><button type="button" class="link small" id="notype">Stop typing answers</button></div></form>`;
    const t = $("#mine", el); t.focus();
    t.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); flip(); } };
    $("#tf", el).onsubmit = (e) => { e.preventDefault(); flip(); };
    $("#notype", el).onclick = () => { typed = false; controlsFront(); };
  };
  const flip = () => {
    if (flipped) return;
    flipped = true;
    const mine = $("#mine", el) ? $("#mine", el).value.trim() : "";
    $("#flash", el).classList.add("flipped");
    const k = queue[i];
    const labels = [["Again", "Didn't know it"], ["Hard", "Struggled"], ["Good", "Got it"], ["Easy", "Instant"]];
    $("#controls", el).innerHTML = (mine ? `<div class="feedback small" style="margin-bottom:12px"><span class="eyebrow">You wrote</span><div>${esc(mine)}</div></div>` : "") +
      `<p class="small muted" style="text-align:center;margin:0 0 8px">How well did you remember it?</p><div class="grades">${labels.map(([l, s], g) => `<button class="grade g${g}" data-g="${g}">${l}<small>${s} · ${g === 0 ? "soon" : fmt(k.preview[g])}</small><kbd>${g + 1}</kbd></button>`).join("")}</div>`;
    $$("[data-g]", el).forEach((b) => (b.onclick = () => grade(Number(b.dataset.g))));
    $("[data-g='2']", el).focus();
  };
  const grade = async (g) => {
    const k = queue[i];
    tally[g]++;
    const updated = await act("reviewCard", { id: k.id, grade: g, ms: Date.now() - shownAt });
    if (g === 0 && again.filter((x) => x === k.id).length < 3) { queue.push({ ...k, ...updated }); again.push(k.id); } // retry missed cards before the session ends
    i++;
    if (i >= queue.length) return finish();
    draw();
  };
  const finish = () => {
    document.removeEventListener("keydown", onKey);
    const ok = tally[2] + tally[3], n = tally.reduce((a, b) => a + b, 0);
    el.innerHTML = `<div class="study"><div class="card empty celebrate"><div class="big-ico">🎉</div><h2>Session done</h2>
      <p>You reviewed ${plural(total, "card")}${again.length ? ` and retried ${plural(again.length, "miss", "misses")}` : ""}. ${Math.round((ok / n) * 100)}% felt solid.</p>
      <div class="row" style="justify-content:center;gap:28px;margin-bottom:18px">${["Again", "Hard", "Good", "Easy"].map((l, g) => `<div class="stat"><span class="v">${tally[g]}</span><span class="l">${l}</span></div>`).join("")}</div>
      <p class="small">Misses are good news: they show exactly what to work on, and they'll come back soon.</p>
      <div class="row" style="justify-content:center"><a class="btn primary" href="#/course/${course.id}/cards">Done</a><a class="btn ghost" href="#/course/${course.id}/cards/speed">Play a speed round</a></div></div></div>`;
    refreshSidebar();
  };
  const onKey = (e) => {
    if (!document.body.contains(el) || !$("#flash", el)) { document.removeEventListener("keydown", onKey); return; }
    if (e.target.matches && e.target.matches("textarea, input")) return;
    if (!flipped && (e.key === " " || e.key === "Enter")) { e.preventDefault(); flip(); }
    else if (flipped && ["1", "2", "3", "4"].includes(e.key)) grade(Number(e.key) - 1);
  };
  document.addEventListener("keydown", onKey);
  draw();
}

// ------------------------------------------------------------------ match game
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

async function matchGame(el, course) {
  const cards = (await act("cards", course.id)).filter((k) => k.back.length < 160);
  if (cards.length < 4) { el.innerHTML = needCards(course, 4); return; }
  const pick = shuffle(cards).slice(0, 6);
  const tiles = shuffle(pick.flatMap((k) => [{ id: k.id, side: "q", text: k.front }, { id: k.id, side: "a", text: k.back }]));
  const best = Number(localStorage.getItem("match-best-" + course.id) || 0);
  let sel = null, left = pick.length, mistakes = 0;
  const started = Date.now();
  const results = new Map(pick.map((k) => [k.id, true]));
  el.innerHTML = `<div class="row spread" style="margin-bottom:14px"><a class="link" href="#/course/${course.id}/cards">← Back</a><div class="row"><span class="timer tnum" id="t">0.0s</span>${best ? `<span class="pill">Best ${(best / 1000).toFixed(1)}s</span>` : ""}</div></div>
    <p class="muted small">Click a question, then its answer. Wrong pairs add 2 seconds.</p>
    <div class="match-grid">${tiles.map((t, i) => `<button class="tile ${t.side === "q" ? "term" : ""}" data-i="${i}">${esc(clip(t.text, 130))}</button>`).join("")}</div>`;
  const timer = setInterval(() => { if (!document.body.contains(el)) return clearInterval(timer); const t = $("#t", el); if (t) t.textContent = ((Date.now() - started + mistakes * 2000) / 1000).toFixed(1) + "s"; }, 100);
  $$(".tile", el).forEach((b) => (b.onclick = () => {
    const t = tiles[b.dataset.i];
    if (!sel) { sel = { b, t }; b.classList.add("sel"); return; }
    if (sel.b === b) { b.classList.remove("sel"); sel = null; return; }
    if (sel.t.id === t.id && sel.t.side !== t.side) {
      [sel.b, b].forEach((x) => { x.classList.remove("sel"); x.classList.add("ok"); x.disabled = true; });
      sel = null;
      if (--left === 0) done();
    } else {
      mistakes++; results.set(sel.t.id, false); results.set(t.id, false);
      [sel.b, b].forEach((x) => { x.classList.remove("sel"); x.classList.add("no"); setTimeout(() => x.classList.remove("no"), 400); });
      sel = null;
    }
  }));
  const done = () => {
    clearInterval(timer);
    const ms = Date.now() - started + mistakes * 2000;
    const record = !best || ms < best;
    if (record) localStorage.setItem("match-best-" + course.id, ms);
    act("gameResult", { courseId: course.id, results: pick.map((k) => ({ topicId: k.topicId, ok: results.get(k.id) })) });
    el.innerHTML = `<div class="card empty celebrate"><div class="big-ico">${record ? "🏆" : "🧩"}</div><h2>${(ms / 1000).toFixed(1)} seconds</h2><p>${record ? "New personal best!" : `Your best is ${(best / 1000).toFixed(1)}s.`} ${mistakes ? plural(mistakes, "mismatch", "mismatches") + "." : "No mistakes!"}</p>
      <div class="row" style="justify-content:center"><button class="btn primary" id="again">Play again</button><a class="btn ghost" href="#/course/${course.id}/cards">Back to flashcards</a></div></div>`;
    $("#again", el).onclick = () => matchGame(el, course);
  };
}

// ------------------------------------------------------------------ speed round
async function speedRound(el, course) {
  const cards = await act("cards", course.id);
  if (cards.length < 4) { el.innerHTML = needCards(course, 4); return; }
  const best = Number(localStorage.getItem("speed-best-" + course.id) || 0);
  el.innerHTML = `<div class="study"><a class="link" href="#/course/${course.id}/cards">← Back</a><div class="card empty" style="margin-top:14px"><div class="big-ico">⚡</div><h2>Speed round</h2><p>60 seconds. Pick the right answer with the mouse or keys <kbd>1</kbd>–<kbd>4</kbd>. Each correct answer in a row is worth more.</p>${best ? `<p class="small">Your best: <b>${best}</b> points</p>` : ""}<button class="btn accent big" id="go">Start</button></div></div>`;
  $("#go", el).onclick = () => play();
  $("#go", el).focus();

  function play() {
    const end = Date.now() + 60_000;
    let score = 0, streak = 0, answered = 0, right = 0, locked = false;
    const results = [];
    let order = shuffle(cards);
    let qi = 0;
    const next = () => {
      if (qi >= order.length) { order = shuffle(cards); qi = 0; }
      const k = order[qi++];
      const wrong = shuffle(cards.filter((x) => x.id !== k.id && x.back !== k.back)).slice(0, 3);
      const opts = shuffle([k, ...wrong]);
      locked = false;
      el.innerHTML = `<div class="study"><div class="row spread"><span class="timer tnum" id="t"></span><div class="row"><span class="pill violet">Streak ×${Math.min(5, streak + 1)}</span><span class="big-num" style="font-size:1.6rem">${score}</span></div></div>
        <div class="card" style="margin:16px 0"><div class="eyebrow">${esc(topicName(course, k.topicId)) || "Question"}</div><div class="display" style="font-size:1.25rem;margin-top:6px">${esc(k.front)}</div></div>
        <div class="options">${opts.map((o, i) => `<button class="option" data-o="${i}"><span class="letter">${i + 1}</span><span>${esc(clip(o.back, 200))}</span></button>`).join("")}</div></div>`;
      const pickIt = (i) => {
        if (locked) return; locked = true;
        const ok = opts[i].id === k.id;
        answered++; results.push({ topicId: k.topicId, ok });
        if (ok) { right++; streak++; score += 10 * Math.min(5, streak); } else streak = 0;
        $$(".option", el).forEach((b, j) => { b.disabled = true; if (opts[j].id === k.id) b.classList.add("right"); else if (j === i) b.classList.add("wrong"); });
        setTimeout(() => (Date.now() < end ? next() : finish()), ok ? 350 : 1100); // a wrong answer stays visible a moment longer, so you learn the right one
      };
      $$(".option", el).forEach((b) => (b.onclick = () => pickIt(Number(b.dataset.o))));
      keyHandler = (e) => { if (["1", "2", "3", "4"].includes(e.key)) pickIt(Number(e.key) - 1); };
    };
    let keyHandler = null;
    const onKey = (e) => keyHandler && keyHandler(e);
    document.addEventListener("keydown", onKey);
    const timer = setInterval(() => {
      if (!document.body.contains(el)) { clearInterval(timer); document.removeEventListener("keydown", onKey); return; }
      const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      const t = $("#t", el); if (t) { t.textContent = `${s}s`; t.classList.toggle("low", s <= 10); }
      if (s <= 0 && !locked) finish();
    }, 200);
    const finish = () => {
      clearInterval(timer); document.removeEventListener("keydown", onKey);
      const record = score > best;
      if (record) localStorage.setItem("speed-best-" + course.id, score);
      act("gameResult", { courseId: course.id, results });
      el.innerHTML = `<div class="study"><div class="card empty celebrate"><div class="big-ico">${record ? "🏆" : "⚡"}</div><h2>${score} points</h2><p>${right} of ${answered} right${record ? ". New personal best!" : best ? `. Best: ${best}.` : "."}</p>
        <div class="row" style="justify-content:center"><button class="btn primary" id="again">Play again</button><a class="btn ghost" href="#/course/${course.id}/cards/review">Review due cards</a></div></div></div>`;
      $("#again", el).onclick = () => play();
    };
    next();
  }
}

const needCards = (course, n) => `<div class="card empty"><div class="big-ico">🃏</div><h2>You need at least ${n} flashcards</h2><p>Games are built from your cards. Make some first.</p><a class="btn primary" href="#/course/${course.id}/cards">Make flashcards</a></div>`;
