// Finding the passages that answer a question: BM25 keyword ranking over all chunks in a course.
// Works offline and with every AI provider, since it needs no embeddings.
const STOP = new Set(("a an the and or of to in on for is are was were be been it this that these those with as by at from " +
  "what which who whom how why when where do does did can could should would will about into than then there their " +
  "och att det som en ett är på för med av till den de har inte om var vad hur varför när ska kan").split(" "));

const tokens = (s) => (String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter((t) => t.length > 1 && !STOP.has(t))
  .map((t) => (t.length > 4 ? t.replace(/(ing|ed|es|s|er|ar|or|na|en)$/u, "") : t)); // crude stemming, good enough for ranking

class Index {
  constructor(chunks) {
    this.chunks = chunks;
    this.docs = chunks.map((c) => { const tf = new Map(); const t = tokens(c.text + " " + (c.file || "")); t.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1)); return { tf, len: t.length }; });
    this.avg = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
    this.df = new Map();
    this.docs.forEach((d) => d.tf.forEach((_v, w) => this.df.set(w, (this.df.get(w) || 0) + 1)));
  }
  search(query, k = 10) {
    const q = [...new Set(tokens(query))];
    const N = this.docs.length;
    const scored = this.docs.map((d, i) => {
      let s = 0;
      for (const w of q) {
        const f = d.tf.get(w); if (!f) continue;
        const idf = Math.log(1 + (N - this.df.get(w) + 0.5) / (this.df.get(w) + 0.5));
        s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.len / this.avg));
      }
      return { i, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k);
    return scored.map((x) => this.chunks[x.i]);
  }
}

module.exports = { Index, tokens };
