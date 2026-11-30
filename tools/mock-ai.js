// Development only: a fake AI that returns well-formed answers for every feature, so the whole app can be
// clicked through without spending API credit. Enabled with SB_MOCK_AI=1 when running from source.
module.exports = function mock({ system, messages }) {
  const user = messages[messages.length - 1].content;
  const refs = [...new Set((user.match(/\[S(\d+)\]/g) || []).map((m) => Number(m.slice(2, -1))))];
  const r = (i) => refs[i % Math.max(1, refs.length)] || 1;
  const j = (o) => JSON.stringify(o);
  if (/Reply with OK/.test(system)) return "OK";
  if (/Organize this material into/.test(user)) {
    const n = 5, per = Math.ceil(refs.length / n);
    return j({ language: "English", overview: "A course on software process improvement, agile methods and Scrum.", topics: Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, title: ["Process improvement", "CMMI maturity levels", "Agile principles", "Scrum roles & events", "Measurement"][i], summary: "What it is, why it matters and how it is applied.", keyTerms: ["term A", "term B"], refs: refs.slice(i * per, (i + 1) * per) })) });
  }
  if (/Write \d+ flashcards/.test(user)) {
    const n = Number(user.match(/Write (\d+) flashcards/)[1]);
    return j({ cards: Array.from({ length: n }, (_, i) => ({ front: `Mock question ${i + 1}: what does concept ${i + 1} mean?`, back: `Concept ${i + 1} is the short, one-idea answer number ${i + 1}.`, hint: i % 3 ? "" : "Think about the lecture slides", topicId: `t${(i % 5) + 1}`, refs: [r(i)] })) });
  }
  if (/Write a practice exam/.test(user)) {
    const q = [];
    for (let i = 0; i < 4; i++) q.push({ type: "mcq", prompt: `Which statement about topic ${i + 1} is correct?`, options: ["Correct option", "Distractor B", "Distractor C", "Distractor D"], answerIndex: 0, explanation: "Because the slides say so.", modelAnswer: "", rubric: [], points: 1, topicId: `t${(i % 5) + 1}`, refs: [r(i)] });
    q.push({ type: "short", prompt: "Explain the difference between staged and continuous CMMI.", modelAnswer: "Staged rates the organisation; continuous rates each process area.", rubric: ["staged = org level", "continuous = per area"], points: 2, topicId: "t2", refs: [r(5)] });
    q.push({ type: "essay", prompt: "Discuss when agile methods are a poor fit.", modelAnswer: "Large, safety-critical, regulated contexts…", rubric: ["size", "regulation", "distributed teams"], points: 5, topicId: "t3", refs: [r(6)] });
    return j({ title: "Mock practice exam", questions: q });
  }
  if (/Grade these answers/.test(user)) {
    const ids = [...user.matchAll(/"id":"(q\d+)"/g)].map((m) => m[1]);
    return j({ grades: ids.map((id) => ({ id, score: 1, feedback: "Good start: you named the main idea. You missed the second rubric point; add an example [S3].", missing: ["second key point"] })) });
  }
  if (/debrief/.test(user)) return "Overall a solid interview.\n- Strength: clear definitions\n- Work on: giving examples\n- Next step: review the CMMI flashcards.";
  if (/Interview so far|start of the interview/.test(user)) {
    const grading = /grade the student's LAST answer/.test(user);
    const n = (user.match(/^Q\d+:/gm) || []).length + 1;
    return j({ ...(grading ? { grade: { score: 6, strengths: ["Correct core definition"], improvements: ["Explain why it matters", "Give a concrete example"], modelAnswer: "A model answer that covers **why** and an example [S2].", refs: [r(1)] } } : {}), next: { question: `Mock question ${n}: how would you explain process maturity to a new team member?`, topicId: `t${(n % 5) + 1}`, refs: [r(n)] } });
  }
  if (/Plan about \d+ episodes/.test(user)) {
    return j({ episodes: [0, 1, 2].map((i) => ({ title: ["Why processes need improving", "Climbing the CMMI ladder", "Scrum in practice"][i], angle: "A focused look at one theme with examples.", goals: ["Explain the core idea", "Apply it to a case"], topicIds: [`t${i + 1}`], refs: refs.slice(i * 5, i * 5 + 5) })) });
  }
  if (/customization prompt/.test(user)) {
    return j({ notebookPrompt: "Focus only on CMMI maturity levels. Explain each level with an example, aimed at a university student preparing for an exam.", outline: [{ segment: "Intro", points: ["Why maturity models exist"] }, { segment: "The five levels", points: ["Initial", "Managed", "Defined"] }], script: "A: Welcome back!\nB: Today we're climbing the CMMI ladder.\nA: Let's start at level one…", recall: ["Name the five CMMI levels.", "What changes between level 2 and 3?", "Why might a team skip CMMI?"] });
  }
  // chat
  return `**Short answer:** this comes from your slides [S${r(0)}].\n\nMore detail:\n- First point, supported by [S${r(1)}]\n- Second point [S${r(2)}]\n\nCheck yourself: can you explain it without looking?`;
};
