// Today: progress across all courses, and what to do next.
import { act, esc, $, $$, state, newCourseDialog, plural } from "../app.js";

export async function renderHome(main) {
  const st = await act("stats");
  const hour = new Date().getHours();
  const hello = hour < 5 ? "Studying late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  if (!state.courses.length) {
    main.innerHTML = `<div class="page"><div class="card empty" style="padding:60px 24px">
      <div class="big-ico">✳</div><h1>Welcome to Study Buddy</h1>
      <p>Turn your course material into flashcards, practice exams, mock interviews, podcast episodes and a chat that shows its sources.</p>
      <ol class="steps" style="max-width:420px;margin:0 auto 22px;text-align:left">
        <li><div><b>Create a course</b> for each subject.</div></li>
        <li><div><b>Add your material:</b> notes, slides, book chapters, past exams.</div></li>
        <li><div><b>Pick a way to study.</b> Your progress shows up here.</div></li>
      </ol>
      <div class="row" style="justify-content:center"><button class="btn accent big" id="nc">Create your first course</button>${state.hasKey ? "" : `<a class="btn ghost big" href="#/settings">Add AI key</a>`}</div>
    </div></div>`;
    $("#nc", main).onclick = newCourseDialog;
    return;
  }

  const nexts = await Promise.all(st.courses.map((c) => act("nextStep", c.id).then((n) => ({ c, n }))));
  const goalPct = Math.min(100, Math.round((st.todayMinutes / Math.max(1, st.dailyGoal)) * 100));
  const totalDue = st.courses.reduce((a, c) => a + c.due, 0);
  const r = 34, C = 2 * Math.PI * r;

  main.innerHTML = `<div class="page stack">
    <div class="page-head"><div><h1>${hello}</h1><div class="sub">${st.streak ? `${st.streak}-day streak. ${st.studiedToday ? "Today counts already." : "Study today to keep it going."}` : "Small, daily sessions add up fastest."}</div></div></div>

    <div class="grid four">
      <div class="card stat"><span class="l">Today</span><div class="row" style="gap:14px;flex-wrap:nowrap">
        <svg width="80" height="80" viewBox="0 0 80 80" class="ring" role="img" aria-label="${st.todayMinutes} of ${st.dailyGoal} minutes"><circle class="bg" cx="40" cy="40" r="${r}"/><circle class="fg" cx="40" cy="40" r="${r}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - goalPct / 100)}"/></svg>
        <div><span class="v">${st.todayMinutes}</span><div class="l">of ${st.dailyGoal} min goal</div></div></div></div>
      <div class="card stat"><span class="l">Streak</span><span class="v">${st.streak} 🔥</span><span class="l">Best: ${plural(st.best, "day")}</span></div>
      <div class="card stat"><span class="l">Level ${st.level}</span><span class="v">${st.xp.toLocaleString()} XP</span><div class="level-bar" role="progressbar" aria-valuenow="${Math.round(st.levelProgress * 100)}" aria-valuemax="100" aria-label="Progress to next level"><i style="width:${Math.round(st.levelProgress * 100)}%"></i></div><span class="l">${st.xpToNext} XP to level ${st.level + 1}</span></div>
      <div class="card stat"><span class="l">Flashcards today</span><span class="v">${totalDue}</span><span class="l">${st.weekAccuracy != null ? `${st.weekAccuracy}% correct this week` : "Accuracy shows after practice"}</span></div>
    </div>

    <section aria-labelledby="next-h"><h2 id="next-h" style="margin:6px 0 12px">Up next</h2>
      <div class="grid two">${nexts.map(({ c, n }) => `<a class="mode-card" href="${nextHref(c, n)}"><span class="row" style="gap:8px"><span class="dot" style="--c:var(--${c.color})"></span><span class="eyebrow">${esc(c.name)}</span></span><b>${esc(n.title)}</b><span class="small muted">${esc(n.why)}</span></a>`).join("")}</div>
    </section>

    <div class="grid two" style="align-items:start">
      <section class="card"><div class="row spread"><h3>Study time, last 14 days</h3><span class="small muted">minutes</span></div>${barChart(st.days, st.dailyGoal)}
        <details class="small" style="margin-top:8px"><summary>Show as table</summary><table class="small tnum" style="width:100%;margin-top:6px">${st.days.map((d) => `<tr><td>${d.day}</td><td style="text-align:right">${d.minutes} min</td><td style="text-align:right">${d.items} items</td></tr>`).join("")}</table></details></section>
      <section class="card"><h3>Knowing what you know</h3>
        <p class="small muted">In practice exams you mark answers as sure or unsure. Good learners are right when they're sure and spot when they're not.</p>
        ${st.calibration.sureN + st.calibration.unsureN ? `
          <div class="mastery-row"><span>When sure</span><div class="meter"><i style="width:${st.calibration.sure || 0}%"></i></div><span class="tnum small">${st.calibration.sure == null ? "–" : st.calibration.sure + "%"}</span></div>
          <div class="mastery-row"><span>When unsure</span><div class="meter"><i style="width:${st.calibration.unsure || 0}%;background:var(--chart-2)"></i></div><span class="tnum small">${st.calibration.unsure == null ? "–" : st.calibration.unsure + "%"}</span></div>
          <p class="small" style="margin-top:8px">${calibrationNote(st.calibration)}</p>` : `<p class="small">Take a practice exam and rate your confidence to see this.</p>`}
        <hr><h3>What you've practised</h3>
        <div class="chips" style="margin-top:8px">${Object.entries({ card: "Flashcard reviews", game: "Game answers", mcq: "Exam MCQs", open: "Written exam answers", interview: "Interview answers", chat: "Questions asked", podcast: "Episodes" }).filter(([k]) => st.byKind[k]).map(([k, l]) => `<span class="pill">${l}: <b class="tnum">${st.byKind[k]}</b></span>`).join("") || `<span class="small muted">Nothing yet. Every review, game and exam counts.</span>`}</div>
      </section>
    </div>

    ${st.courses.map((c) => `<section class="card">
      <div class="row spread"><div class="row"><span class="dot" style="--c:var(--${c.color})"></span><h2>${esc(c.name)}</h2></div><a class="btn small ghost" href="#/course/${c.id}">Open course</a></div>
      <div class="grid two" style="margin-top:12px;align-items:start">
        <div><div class="eyebrow" style="margin-bottom:8px">Topic mastery</div>
          ${c.topics.length ? c.topics.map((t) => `<div class="mastery-row"><span title="${esc(t.title)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.title)}</span><div class="meter" data-tip="${esc(t.title)}: ${t.mastery == null ? "not practised yet" : t.mastery + "% · " + plural(t.attempts, "attempt")}"><i style="width:${t.mastery || 0}%"></i></div><span class="tnum small ${t.mastery == null ? "muted" : ""}">${t.mastery == null ? "–" : t.mastery + "%"}</span></div>`).join("")
            : `<p class="small muted">${c.materials ? `<a href="#/course/${c.id}">Map the course into topics</a> to track mastery.` : `<a href="#/course/${c.id}">Add material</a> to get started.`}</p>`}
        </div>
        <div>
          <div class="eyebrow" style="margin-bottom:8px">Flashcards</div>
          ${c.cards ? `${stackBar(c)}<div class="row small muted" style="margin-top:6px;gap:14px"><span><i class="dot" style="display:inline-block;--c:var(--chart)"></i> Mastered ${c.mature}</span><span><i class="dot" style="display:inline-block;--c:var(--chart-2)"></i> Learning ${c.learning}</span><span><i class="dot" style="display:inline-block;--c:var(--line)"></i> New ${c.newCards}</span></div>` : `<p class="small muted">No cards yet.</p>`}
          <div class="eyebrow" style="margin:16px 0 8px">Practice exam scores</div>
          ${c.exams.length ? lineChart(c.exams) : `<p class="small muted">No exams taken yet.</p>`}
        </div>
      </div>
    </section>`).join("")}
  </div>`;
}

function nextHref(c, n) {
  return { review: `#/course/${c.id}/cards/review`, cards: `#/course/${c.id}/cards/new/${n.topicId || ""}`, interview: `#/course/${c.id}/interview/new/${n.topicId || ""}`, exam: `#/course/${c.id}/exam` }[n.kind] || `#/course/${c.id}`;
}

function calibrationNote(cal) {
  if (cal.sure == null || cal.unsure == null) return "Keep rating your confidence to get a clearer picture.";
  if (cal.sure < 70) return "You're often wrong when you feel sure. Slow down on familiar-looking questions and check the details.";
  if (cal.sure - cal.unsure >= 20) return "Well calibrated: your feeling of knowing is a reliable guide. Spend your time on the unsure ones.";
  return "Your unsure answers are often right too. You may know more than you think.";
}

// Single-series bar chart: minutes per day, with the daily goal as a dashed line.
function barChart(days, goal) {
  const W = 560, H = 180, P = { l: 30, r: 8, t: 10, b: 24 };
  const max = Math.max(goal, ...days.map((d) => d.minutes), 10);
  const iw = W - P.l - P.r, ih = H - P.t - P.b, bw = iw / days.length;
  const y = (v) => P.t + ih - (v / max) * ih;
  const ticks = [0, Math.round(max / 2), max];
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Study minutes per day for the last 14 days">
    ${ticks.map((t) => `<line class="gridline" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-label" x="${P.l - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join("")}
    ${days.map((d, i) => { const h = Math.max(d.minutes ? 3 : 0, (d.minutes / max) * ih); const x = P.l + i * bw + bw * 0.18, w = bw * 0.64; const lbl = new Date(d.day).toLocaleDateString(undefined, { weekday: "short", day: "numeric" });
      return `<g data-tip="${lbl}: ${d.minutes} min · ${d.items} items"><rect class="hit" x="${P.l + i * bw}" y="${P.t}" width="${bw}" height="${ih}"/>${h ? `<path class="bar ${d.minutes < goal ? "goal-miss" : ""}" d="M${x},${P.t + ih} v${-(h - 4)} q0,-4 4,-4 h${w - 8} q4,0 4,4 v${h - 4} z"/>` : ""}</g>
        ${i % 2 === 1 || i === days.length - 1 ? `<text class="axis-label" x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${i === days.length - 1 ? "Today" : new Date(d.day).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</text>` : ""}`; }).join("")}
    <line class="goal" x1="${P.l}" x2="${W - P.r}" y1="${y(goal)}" y2="${y(goal)}"/><text class="axis-label" x="${W - P.r}" y="${y(goal) - 5}" text-anchor="end">goal ${goal}</text>
  </svg>`;
}

function stackBar(c) {
  const t = c.cards, seg = [[c.mature, "var(--chart)", "Mastered"], [c.learning, "var(--chart-2)", "Learning"], [c.newCards, "var(--line)", "New"]].filter((s) => s[0]);
  return `<div style="display:flex;gap:2px;height:14px;border-radius:6px;overflow:hidden" role="img" aria-label="${c.mature} mastered, ${c.learning} learning, ${c.newCards} new">${seg.map(([n, col, l]) => `<div data-tip="${l}: ${n}" style="flex:${n};background:${col}"></div>`).join("")}</div>`;
}

// Single-series line chart: practice exam score over attempts.
function lineChart(exams) {
  const W = 420, H = 130, P = { l: 30, r: 10, t: 10, b: 20 };
  const iw = W - P.l - P.r, ih = H - P.t - P.b;
  const x = (i) => P.l + (exams.length === 1 ? iw / 2 : (i / (exams.length - 1)) * iw);
  const y = (v) => P.t + ih - (v / 100) * ih;
  const pts = exams.map((e, i) => [x(i), y(e.pct)]);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Exam scores: ${exams.map((e) => e.pct + "%").join(", ")}">
    ${[0, 50, 100].map((t) => `<line class="gridline" x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-label" x="${P.l - 6}" y="${y(t) + 4}" text-anchor="end">${t}%</text>`).join("")}
    ${pts.length > 1 ? `<path class="line" d="M${pts.map((p) => p.join(",")).join(" L")}"/>` : ""}
    ${exams.map((e, i) => `<g data-tip="${esc(e.title)} · ${new Date(e.t).toLocaleDateString()}: ${e.pct}%"><circle cx="${pts[i][0]}" cy="${pts[i][1]}" r="12" fill="transparent"/><circle class="pt" cx="${pts[i][0]}" cy="${pts[i][1]}" r="5"/></g>`).join("")}
    <text class="axis-label" x="${pts[pts.length - 1][0]}" y="${pts[pts.length - 1][1] - 10}" text-anchor="middle">${exams[exams.length - 1].pct}%</text>
  </svg>`;
}
