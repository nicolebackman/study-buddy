// Every AI-powered study feature: the prompts and how their answers are shaped.
// Material is passed as numbered passages ("[S12] Lecture 3.pdf, Page 4") so every generated item can
// point back to where it came from. Grounding everything in the user's own material keeps answers honest.
const ai = require("./ai");

const BUDGET = 120_000; // characters of material per request (~30k tokens): fits every provider comfortably

const TUTOR =
  "You are Study Buddy, an expert, encouraging tutor. You base everything on the student's own course material, " +
  "which is given as numbered passages like [S12]. Never invent facts that contradict the material; when you add general knowledge " +
  "beyond it, say so briefly. Use plain, clear language. Apply evidence-based learning: retrieval practice, elaboration (ask why/how), " +
  "concrete examples, and specific, actionable feedback.";

const langRule = (course) => (course.language && course.language !== "auto"
  ? `Write everything in ${course.language}.`
  : "Write everything in the same language as the course material (if it is mixed, use the dominant language).");

const ref = (c) => `[S${c.n}] ${c.file}, ${c.label}${c.kind === "exam" ? " (past exam)" : ""}`;
const passage = (c) => `${ref(c)}\n${c.text}`;

// Pick passages that fit the budget, spread evenly across the material so nothing is silently skipped.
function pack(chunks, budget = BUDGET) {
  const total = chunks.reduce((a, c) => a + c.text.length + 60, 0);
  if (total <= budget) return chunks.map(passage).join("\n\n");
  const ratio = budget / total;
  const step = 1 / ratio;
  const picked = [];
  for (let i = 0; i < chunks.length; i += step) picked.push(chunks[Math.floor(i)]);
  return picked.map(passage).join("\n\n");
}

// For a topic-focused task: the topic's own passages first, topped up with neighbours.
function chunksFor(course, chunks, topicIds) {
  if (!topicIds || !topicIds.length || !course.topics) return chunks;
  const wanted = new Set();
  course.topics.filter((t) => topicIds.includes(t.id)).forEach((t) => (t.refs || []).forEach((n) => wanted.add(n)));
  const sel = chunks.filter((c) => wanted.has(c.n));
  return sel.length ? sel : chunks;
}

const topicList = (course) => (course.topics || []).map((t) => `${t.id}: ${t.title}`).join("\n") || "(no topic map yet)";
const cleanRefs = (refs, chunks) => {
  const ok = new Set(chunks.map((c) => c.n));
  return [...new Set((refs || []).map((r) => Number(String(r).replace(/\D/g, ""))).filter((n) => ok.has(n)))].slice(0, 6);
};
const allRefs = (refs, chunks) => {
  const ok = new Set(chunks.map((c) => c.n));
  return [...new Set((refs || []).map((r) => Number(String(r).replace(/\D/g, ""))).filter((n) => ok.has(n)))];
};
const validTopic =(course, id) => ((course.topics || []).some((t) => t.id === id) ? id : null);

// ------------------------------------------------------------------ topic map
async function analyze(key, course, chunks, signal) {
  const system = TUTOR + "\nYou are mapping a course so the student can study it topic by topic.";
  const user =
    `Course: "${course.name}"\n\nMaterial:\n${pack(chunks)}\n\n` +
    "Organize this material into 4-14 study topics (themes a teacher would make into separate lessons), in a sensible learning order. " +
    "For each topic list the passage numbers that cover it (every passage should belong to at least one topic). " +
    "Also note which language the material is in.\n\n" +
    `${langRule(course)}\n\n` +
    'JSON shape: {"language": "English", "overview": "2-3 sentence summary of the whole course", "topics": [{"id": "t1", "title": "short title", ' +
    '"summary": "1-2 sentences on what it covers", "keyTerms": ["term", "..."], "refs": [12, 13]}]}';
  const out = await ai.askJSON(key, { system, user, maxTokens: 16000, effort: "medium", signal });
  const topics = (out.topics || []).slice(0, 16).map((t, i) => ({
    id: `t${i + 1}`, title: String(t.title || `Topic ${i + 1}`), summary: String(t.summary || ""),
    keyTerms: (t.keyTerms || []).slice(0, 8).map(String), refs: allRefs(t.refs, chunks),
  }));
  return { language: String(out.language || ""), overview: String(out.overview || ""), topics };
}

// ------------------------------------------------------------------ ask (chat with sources)
async function chat(key, course, index, history, question, signal) {
  // Use the last few turns to search too, so follow-ups like "why?" still find the right passages.
  const lastUser = history.filter((m) => m.role === "user").slice(-2).map((m) => m.text).join(" ");
  let found = index.search(question + " " + lastUser, 12);
  if (found.length < 4) found = found.concat(index.search(question, 12)).filter((c, i, a) => a.indexOf(c) === i);
  const system =
    TUTOR + "\nAnswer the student's question using ONLY the passages provided where possible. " +
    "Cite the passages you use inline as [S12] right after the claim they support (several are fine: [S3][S8]). " +
    "If the passages don't contain the answer, say clearly that it isn't in their material, then (optionally) give a brief general answer marked as 'Not from your material'. " +
    "Structure: a direct answer first (1-3 sentences), then explanation with an example if helpful. Use short paragraphs, '- ' bullets and **bold** for key terms. Keep it under 300 words unless asked for more. " +
    "End with one short 'Check yourself:' question that makes the student recall the key idea. " + langRule(course);
  const context = found.length ? found.map(passage).join("\n\n") : "(no matching passages found)";
  const messages = history.slice(-8).map((m) => ({ role: m.role, content: m.text }));
  messages.push({ role: "user", content: `Relevant passages from my course "${course.name}":\n\n${context}\n\n---\nMy question: ${question}` });
  const text = await ai.ask(key, { system, messages, maxTokens: 6000, effort: "medium", signal });
  const cited = [...new Set((text.match(/\[S(\d+)\]/g) || []).map((m) => Number(m.slice(2, -1))))];
  return { text, sources: found.filter((c) => cited.includes(c.n)).map((c) => c.n) };
}

// ------------------------------------------------------------------ flashcards
async function flashcards(key, course, chunks, { topicIds, count, style }, signal) {
  const pool = chunksFor(course, chunks, topicIds);
  const styles = {
    mixed: "a mix of definitions, why/how questions, cause-effect, compare/contrast and applied examples",
    definitions: "key terms and their definitions",
    concepts: "why/how questions that require understanding, not just recall",
    application: "short scenario or problem cards where the student applies a concept",
  };
  const system = TUTOR + "\nYou write excellent flashcards following the minimum-information principle: one idea per card, unambiguous question, short answer (max ~40 words).";
  const user =
    `Topics in this course:\n${topicList(course)}\n\nMaterial:\n${pack(pool)}\n\n` +
    `Write ${count} flashcards: ${styles[style] || styles.mixed}. Cover the most important, exam-relevant ideas first and spread them across the material. ` +
    "Avoid yes/no questions and avoid answers that just repeat the question. Add an optional short hint (a cue, not the answer). " + langRule(course) + "\n\n" +
    'JSON: {"cards": [{"front": "question", "back": "answer", "hint": "optional cue", "topicId": "t1", "refs": [12]}]}';
  const out = await ai.askJSON(key, { system, user, maxTokens: 16000, effort: "medium", signal });
  return (out.cards || []).filter((c) => c.front && c.back).map((c) => ({
    front: String(c.front), back: String(c.back), hint: c.hint ? String(c.hint) : "",
    topicId: validTopic(course, c.topicId), refs: cleanRefs(c.refs, chunks),
  }));
}

// ------------------------------------------------------------------ practice exam
async function exam(key, course, chunks, cfg, signal) {
  const pool = chunksFor(course, chunks.filter((c) => c.kind !== "exam"), cfg.topicIds);
  const past = chunks.filter((c) => c.kind === "exam");
  const mix = [cfg.mcq && `${cfg.mcq} multiple-choice (4 options, one correct, plausible distractors based on common misconceptions)`,
    cfg.short && `${cfg.short} short-answer (answerable in 2-5 sentences)`,
    cfg.essay && `${cfg.essay} longer essay/problem questions`].filter(Boolean).join(", ");
  const system = TUTOR + "\nYou are an experienced examiner writing a fair, well-balanced practice exam.";
  const user =
    `Topics:\n${topicList(course)}\n\nCourse material:\n${pack(pool, past.length ? BUDGET * 0.7 : BUDGET)}\n\n` +
    (past.length && cfg.usePast
      ? `Past exams for this course (match their style, difficulty, phrasing and point weighting, but do NOT copy questions):\n${pack(past, BUDGET * 0.3)}\n\n`
      : "") +
    `Write a practice exam with ${mix}. Difficulty: ${cfg.difficulty || "exam level"}. ` +
    "Mix recall with understanding and application (Bloom's levels: remember, understand, apply, analyze). Interleave topics rather than grouping them. " +
    "For each question give a model answer and a short grading rubric (the key points that earn credit). " + langRule(course) + "\n\n" +
    'JSON: {"title": "short exam title", "questions": [{"type": "mcq" | "short" | "essay", "prompt": "...", "options": ["A", "B", "C", "D"] (mcq only), ' +
    '"answerIndex": 0 (mcq only), "explanation": "why the right answer is right (mcq)", "modelAnswer": "...", "rubric": ["key point 1", "..."], "points": 1, "topicId": "t1", "refs": [12]}]}';
  const out = await ai.askJSON(key, { system, user, maxTokens: 24000, effort: "high", signal });
  const questions = (out.questions || []).filter((q) => q.prompt).map((q, i) => {
    const type = ["mcq", "short", "essay"].includes(q.type) ? q.type : "short";
    const options = type === "mcq" ? (q.options || []).map(String).slice(0, 6) : undefined;
    return {
      id: `q${i + 1}`, type, prompt: String(q.prompt), options,
      answerIndex: type === "mcq" ? Math.max(0, Math.min((options || []).length - 1, Number(q.answerIndex) || 0)) : undefined,
      explanation: q.explanation ? String(q.explanation) : "", modelAnswer: String(q.modelAnswer || ""),
      rubric: (q.rubric || []).map(String), points: Math.max(1, Number(q.points) || (type === "essay" ? 5 : type === "short" ? 2 : 1)),
      topicId: validTopic(course, q.topicId), refs: cleanRefs(q.refs, chunks),
    };
  });
  return { title: String(out.title || "Practice exam"), questions };
}

async function gradeExam(key, course, chunks, examObj, answers, signal) {
  const open = examObj.questions.filter((q) => q.type !== "mcq");
  const results = {};
  for (const q of examObj.questions.filter((x) => x.type === "mcq")) {
    const ok = answers[q.id] === q.answerIndex;
    results[q.id] = { score: ok ? q.points : 0, feedback: ok ? "Correct." : q.explanation || "" };
  }
  const toGrade = open.filter((q) => String(answers[q.id] || "").trim());
  open.filter((q) => !String(answers[q.id] || "").trim()).forEach((q) => (results[q.id] = { score: 0, feedback: "Not answered.", missing: q.rubric }));
  if (toGrade.length) {
    const refs = new Set(toGrade.flatMap((q) => q.refs));
    const ctx = chunks.filter((c) => refs.has(c.n));
    const system = TUTOR + "\nYou grade fairly and consistently against the rubric, giving partial credit. Feedback is specific: what was right, what was missing or wrong, and how to improve.";
    const user =
      (ctx.length ? `Relevant material:\n${ctx.map(passage).join("\n\n")}\n\n` : "") +
      "Grade these answers:\n\n" + toGrade.map((q) => JSON.stringify({ id: q.id, question: q.prompt, points: q.points, rubric: q.rubric, modelAnswer: q.modelAnswer, studentAnswer: answers[q.id] })).join("\n") +
      "\n\n" + langRule(course) + "\n\n" +
      'JSON: {"grades": [{"id": "q2", "score": 1.5, "feedback": "2-4 sentences addressed to the student", "missing": ["key point they missed"]}]}';
    const out = await ai.askJSON(key, { system, user, maxTokens: 12000, effort: "medium", signal });
    for (const g of out.grades || []) {
      const q = toGrade.find((x) => x.id === g.id); if (!q) continue;
      results[q.id] = { score: Math.max(0, Math.min(q.points, Number(g.score) || 0)), feedback: String(g.feedback || ""), missing: (g.missing || []).map(String) };
    }
    toGrade.filter((q) => !results[q.id]).forEach((q) => (results[q.id] = { score: 0, feedback: "Couldn't be graded automatically. Compare with the model answer." }));
  }
  return results;
}

// ------------------------------------------------------------------ interviewer
const STYLES = {
  examiner: "You are a fair but rigorous oral examiner. Ask one clear question at a time, progressing from foundational to deeper (why/how/compare/apply). Adapt: after a weak answer, ask an easier or narrower follow-up on the same idea; after a strong one, go deeper or move on.",
  socratic: "You are a Socratic tutor. Ask one guiding question at a time that leads the student to reason their way to understanding. After a weak answer, give a small hint inside your next question instead of the answer.",
  teachback: "You play a curious, bright 12-year-old. The student must explain concepts to you (the Feynman technique). Ask them to explain one concept at a time, then ask naive follow-up 'but why?' questions where their explanation had gaps or jargon.",
};

async function interviewTurn(key, course, chunks, session, signal) {
  const pool = chunksFor(course, chunks, session.topicIds);
  const system = TUTOR + "\n" + (STYLES[session.style] || STYLES.examiner) + " " + langRule(course);
  const transcript = session.turns.map((t, i) => `Q${i + 1}: ${t.q}\nStudent: ${t.a || "(no answer yet)"}`).join("\n\n");
  const last = session.turns[session.turns.length - 1];
  const grading = last && last.a && !last.grade;
  const user =
    `Topics:\n${topicList(course)}\n\nMaterial:\n${pack(pool, 80_000)}\n\n` +
    (transcript ? `Interview so far:\n${transcript}\n\n` : "This is the start of the interview.\n\n") +
    (grading
      ? "First grade the student's LAST answer (0-10) against the material: what was strong, what to improve (specific and actionable), and a concise model answer. Then ask the next question. "
      : "Ask the first question. ") +
    "Don't repeat earlier questions. Keep each question under 45 words.\n\n" +
    'JSON: {' + (grading ? '"grade": {"score": 7, "strengths": ["..."], "improvements": ["..."], "modelAnswer": "...", "refs": [12]}, ' : "") +
    '"next": {"question": "...", "topicId": "t1", "refs": [12]}}';
  const out = await ai.askJSON(key, { system, user, maxTokens: 8000, effort: "medium", signal });
  const res = {};
  if (grading && out.grade) {
    const g = out.grade;
    res.grade = { score: Math.max(0, Math.min(10, Number(g.score) || 0)), strengths: (g.strengths || []).map(String), improvements: (g.improvements || []).map(String), modelAnswer: String(g.modelAnswer || ""), refs: cleanRefs(g.refs, chunks) };
  }
  if (out.next && out.next.question) res.next = { q: String(out.next.question), topicId: validTopic(course, out.next.topicId), refs: cleanRefs(out.next.refs, chunks) };
  return res;
}

async function interviewSummary(key, course, session, signal) {
  const graded = session.turns.filter((t) => t.grade);
  if (!graded.length) return "";
  const system = TUTOR + " " + langRule(course);
  const user = "Here is a finished practice interview with grades:\n" +
    JSON.stringify(graded.map((t) => ({ q: t.q, a: t.a, score: t.grade.score, improvements: t.grade.improvements }))) +
    "\n\nWrite a short debrief for the student (under 150 words, plain text, '- ' bullets allowed): overall impression, 2 strengths, the 2-3 most important things to work on, and one concrete next study step.";
  return ai.ask(key, { system, user, maxTokens: 3000, effort: "low", signal });
}

// ------------------------------------------------------------------ podcasts (NotebookLM handoff)
async function podcastPlan(key, course, chunks, { minutes }, signal) {
  const totalChars = chunks.reduce((a, c) => a + c.text.length, 0);
  // Roughly one episode per 25k characters of material, so each goes in depth. 2-12 episodes.
  const suggested = Math.max(2, Math.min(12, Math.round(totalChars / 25_000) || 2));
  const system = TUTOR + "\nYou are planning an educational podcast series that covers a course in depth, one theme per episode.";
  const user =
    `Topics:\n${topicList(course)}\n\nMaterial:\n${pack(chunks, 90_000)}\n\n` +
    `Plan about ${suggested} episodes of ~${minutes} minutes each. Each episode has one coherent theme, builds on earlier ones, and together they cover all the material. ` +
    "For each give a catchy but clear title, the angle (what makes it interesting), 3-5 learning goals, and which topics and passages it draws on. " + langRule(course) + "\n\n" +
    'JSON: {"episodes": [{"title": "...", "angle": "1-2 sentences", "goals": ["..."], "topicIds": ["t1"], "refs": [12, 13]}]}';
  const out = await ai.askJSON(key, { system, user, maxTokens: 12000, effort: "medium", signal });
  return (out.episodes || []).map((e, i) => ({
    id: `e${i + 1}`, title: String(e.title || `Episode ${i + 1}`), angle: String(e.angle || ""), goals: (e.goals || []).map(String),
    topicIds: (e.topicIds || []).filter((id) => validTopic(course, id)), refs: allRefs(e.refs, chunks),
  }));
}

async function podcastEpisode(key, course, chunks, ep, { minutes }, signal) {
  let pool = chunks.filter((c) => ep.refs.includes(c.n));
  if (pool.length < 3) pool = chunksFor(course, chunks, ep.topicIds);
  const system = TUTOR + "\nYou write lively, accurate two-host educational podcast episodes. Host A explains; Host B is curious, asks the questions a student would, and summarizes. Use analogies, concrete examples, and recap key points at the end.";
  const user =
    `Episode: "${ep.title}"\nAngle: ${ep.angle}\nLearning goals:\n- ${ep.goals.join("\n- ")}\n\nSource material:\n${pack(pool, 90_000)}\n\n` +
    `1) Write a customization prompt (max 500 characters) for Google NotebookLM's Audio Overview so its hosts focus on exactly this episode's theme and goals.\n` +
    `2) Write an outline of 4-7 segments with the key points of each.\n` +
    `3) Write the full script (~${minutes * 140} words, about ${minutes} minutes spoken) as lines starting with "A:" or "B:". Ground facts in the material.\n` +
    `4) Three short recall questions listeners can answer after the episode.\n${langRule(course)}\n\n` +
    'JSON: {"notebookPrompt": "...", "outline": [{"segment": "title", "points": ["..."]}], "script": "A: ...\\nB: ...", "recall": ["..."]}';
  const out = await ai.askJSON(key, { system, user, maxTokens: 24000, effort: "medium", signal });
  return {
    notebookPrompt: String(out.notebookPrompt || ""), outline: (out.outline || []).map((s) => ({ segment: String(s.segment || ""), points: (s.points || []).map(String) })),
    script: String(out.script || ""), recall: (out.recall || []).map(String), refs: pool.map((c) => c.n),
  };
}

// The source document to upload to NotebookLM: the episode's own passages, verbatim, so its hosts stay on theme.
function podcastSourceDoc(course, chunks, ep, episode) {
  const pool = chunks.filter((c) => (episode.refs || ep.refs).includes(c.n));
  return `# ${ep.title}\n\nCourse: ${course.name}\n\n## Focus of this episode\n${ep.angle}\n\n## Learning goals\n${ep.goals.map((g) => `- ${g}`).join("\n")}\n\n` +
    (episode.outline && episode.outline.length ? `## Outline\n${episode.outline.map((s) => `### ${s.segment}\n${s.points.map((p) => `- ${p}`).join("\n")}`).join("\n\n")}\n\n` : "") +
    `## Source material\n\n${pool.map((c) => `### ${c.file}, ${c.label}\n\n${c.text}`).join("\n\n")}\n`;
}

module.exports = { analyze, chat, flashcards, exam, gradeExam, interviewTurn, interviewSummary, podcastPlan, podcastEpisode, podcastSourceDoc };
