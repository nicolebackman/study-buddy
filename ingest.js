// Reading uploaded material: pull the text out of PDFs, Word, PowerPoint and text files, keeping
// where each piece came from (page or slide) so answers can link back to their source.
const fs = require("fs");
const path = require("path");

const { spawn } = require("child_process");

const IMAGES = [".png", ".jpg", ".jpeg", ".heic", ".tif", ".tiff", ".webp"];
const SUPPORTED = [".pdf", ".docx", ".pptx", ".txt", ".md", ".markdown", ...IMAGES];
// In the packaged app the helper is unpacked next to app.asar, because a program inside the archive can't be run.
const OCR_BIN = path.join(__dirname, "bin", "ocr").replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
const isBlank = (t) => String(t || "").replace(/\s/g, "").length < 25; // a page number or header alone isn't real text

// Read text from scanned pages or images with Apple's Vision framework, on this Mac (nothing is uploaded).
// onPage(done, total) reports progress, since scans take about a second per page.
function ocr(file, pages, onPage) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(OCR_BIN)) return reject(new Error("Text recognition isn't available in this build."));
    const args = [file]; if (pages) args.push(pages.join(","));
    const child = spawn(OCR_BIN, args);
    const out = new Map(); let buf = "", err = "";
    const total = pages ? pages.length : 0;
    child.stdout.on("data", (d) => {
      buf += d; let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const o = JSON.parse(line); out.set(o.page, o.text || ""); if (onPage) onPage(out.size, total); } catch {}
      }
    });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim() || "Couldn't read the scanned pages."))));
  });
}
const CHUNK = 1400; // characters per chunk: about a paragraph or two, small enough to cite precisely

let pdfjs = null;
async function loadPdfjs() {
  if (!pdfjs) pdfjs = await import(require("url").pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  return pdfjs;
}

// Each extractor returns [{ loc: 3, label: "Page 3", text }]
async function readPdf(file, onProgress) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    let text = "";
    for (const it of content.items) text += (it.str || "") + (it.hasEOL ? "\n" : "");
    pages.push({ loc: n, label: `Page ${n}`, text });
    page.cleanup();
  }
  if (doc.destroy) await doc.destroy(); else if (doc.loadingTask) await doc.loadingTask.destroy();
  // Scanned pages have no text layer: recognize just those, so mixed PDFs stay fast.
  const scanned = pages.filter((p) => isBlank(p.text)).map((p) => p.loc);
  if (scanned.length) {
    const read = await ocr(file, scanned, (done, total) => onProgress && onProgress(`Reading scanned pages… ${done} of ${total}`));
    for (const p of pages) if (read.has(p.loc) && !isBlank(read.get(p.loc))) { p.text = read.get(p.loc); p.scanned = true; }
  }
  return pages;
}

async function readDocx(file) {
  const mammoth = require("mammoth");
  const { value } = await mammoth.extractRawText({ path: file });
  return sectionsFromText(value);
}

const xmlText = (xml) => (xml.match(/<a:t>([^<]*)<\/a:t>|<a:br\/>|<\/a:p>/g) || [])
  .map((t) => (t.startsWith("<a:t>") ? decode(t.slice(5, -6)) : "\n")).join("").replace(/\n{3,}/g, "\n\n");
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

async function readPptx(file) {
  const JSZip = require("jszip");
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const num = (n) => Number((n.match(/(\d+)\.xml$/) || [])[1] || 0);
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  const out = [];
  for (const name of slides) {
    const n = num(name);
    let text = xmlText(await zip.file(name).async("string"));
    const notes = zip.file(`ppt/notesSlides/notesSlide${n}.xml`);
    if (notes) {
      const t = xmlText(await notes.async("string")).replace(/^\s*\d+\s*$/m, "").trim();
      if (t) text += "\n\nSpeaker notes: " + t;
    }
    out.push({ loc: n, label: `Slide ${n}`, text });
  }
  return out;
}

// Plain text and Word: split at headings when there are any, otherwise into numbered sections.
function sectionsFromText(text) {
  const lines = String(text).replace(/\r/g, "").split("\n");
  const sections = [];
  let cur = { title: "", lines: [] };
  const flush = () => { if (cur.lines.join("").trim()) sections.push(cur); };
  for (const line of lines) {
    const h = line.match(/^#{1,3}\s+(.+)/);
    if (h) { flush(); cur = { title: h[1].trim(), lines: [line] }; } else cur.lines.push(line);
  }
  flush();
  return sections.map((s, i) => ({ loc: i + 1, label: s.title ? `Section ${i + 1}: ${s.title.slice(0, 60)}` : `Section ${i + 1}`, text: s.lines.join("\n") }));
}

async function readImage(file, onProgress) {
  if (onProgress) onProgress("Reading text in the image…");
  const read = await ocr(file, null);
  return [{ loc: 1, label: "Image", text: read.get(1) || "", scanned: true }];
}

async function extract(file, onProgress) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".pdf") return readPdf(file, onProgress);
  if (IMAGES.includes(ext)) return readImage(file, onProgress);
  if (ext === ".docx") return readDocx(file);
  if (ext === ".pptx") return readPptx(file);
  if ([".txt", ".md", ".markdown"].includes(ext)) return sectionsFromText(fs.readFileSync(file, "utf8"));
  throw new Error("unsupported");
}

// Split each page/section into chunks at paragraph or sentence boundaries.
function chunk(parts) {
  const chunks = [];
  for (const p of parts) {
    const text = p.text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) continue;
    let rest = text;
    while (rest.length) {
      let cut = rest.length;
      if (rest.length > CHUNK * 1.3) {
        const window = rest.slice(0, CHUNK);
        cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "), window.lastIndexOf("\n"));
        if (cut < CHUNK * 0.4) cut = CHUNK; else cut += 1;
      }
      chunks.push({ loc: p.loc, label: p.label, text: rest.slice(0, cut).trim() });
      rest = rest.slice(cut).trim();
    }
  }
  return chunks;
}

module.exports = { extract, chunk, SUPPORTED, IMAGES };
