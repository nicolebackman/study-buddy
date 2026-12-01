<h1 align="center">Study Buddy</h1>

<p align="center">Turn your course material into flashcards, practice exams, mock interviews,<br>podcast episodes and a chat that shows exactly where each answer came from.</p>

<p align="center">
  <a href="https://github.com/nicolebackman/study-buddy/releases/latest"><b>Download for Mac</b></a> ·
  <a href="#install">How to install</a>
</p>

---

## What it does

Create a course, drop in your notes, slides, book chapters and past exams (single files or whole folders), then pick how you want to study. Nothing is generated until you ask for it.

- **Ask your material.** An open chat that answers from your files and cites them like `S12`. Click a citation to see the exact passage, or open the PDF at that page.
- **Flashcards with spaced repetition.** The AI writes one-idea-per-card questions; reviews are scheduled just before you'd forget. Optional "type my answer first" mode, keyboard shortcuts, edit/delete with undo.
- **Games.** *Match* (pair terms against the clock) and *Speed round* (60 seconds of multiple choice with streak bonuses), built from your cards.
- **Practice exams.** Multiple choice, short answer and essay questions at warm-up, exam or stretch level, optionally timed and in the style of your past exams. Written answers are graded against a rubric with feedback, model answers and sources. Rate your confidence per question to see how well you know what you know.
- **Mock interviews.** One question at a time, graded 0–10 with strengths, improvements and a model answer. Three styles: oral examiner, Socratic tutor, and teach-it-back (explain it to a curious 12-year-old).
- **Podcast series.** Plans themed episodes sized to your material, then prepares each for Google NotebookLM: an export with that episode's passages, a ready-to-paste Audio Overview prompt, an outline, a full two-host script and recall questions.
- **Progress dashboard.** Daily goal, streak, XP and levels, study time, mastery per topic, flashcard maturity, exam score trend, confidence calibration, and a single "next step" per course.

### The learning science behind it

| Feature | Principle |
| --- | --- |
| Flashcards, games, exams, interviews | **Retrieval practice**: recalling strengthens memory more than rereading |
| Review scheduling | **Spacing**: reviews spread over growing intervals |
| Mixed review order, mixed exams | **Interleaving**: mixing topics improves discrimination and transfer |
| Interviews, "why & how" cards, chat | **Elaboration** and the **Feynman technique** |
| Sure / unsure ratings | **Metacognition**: calibrating your feeling of knowing |
| Podcasts alongside text | **Multiple representations** of the same material |
| One "next step", short sessions, daily goal | Lower **choice overload** and support **habit formation** |

Study Buddy offers many modes because variety and active practice help everyone, not because people have fixed "learning styles" (matching teaching to a preferred style isn't supported by research).

## Install

1. Download the latest `.zip` from [Releases](https://github.com/nicolebackman/study-buddy/releases/latest) and unzip it.
2. Drag **Study Buddy** into Applications.
3. It isn't signed with a paid Apple certificate, so macOS may say it's "damaged". It isn't. In Terminal run:
   ```bash
   xattr -cr "/Applications/Study Buddy.app"
   ```
4. Open it, go to **Settings** and paste an AI key from [Claude](https://console.anthropic.com/settings/keys), [ChatGPT](https://platform.openai.com/api-keys) or [Gemini](https://aistudio.google.com/apikey).

Needs a Mac with an Apple chip.

## Your data

Courses, material and progress stay on your Mac in `~/Library/Application Support/Study Buddy/`. The API key is encrypted with your Mac's Keychain. When you use a study tool, the relevant passages are sent only to the AI you chose.

Supported files: PDF, Word `.docx`, PowerPoint `.pptx` (including speaker notes), `.txt`, `.md`, and images (PNG, JPG, HEIC, TIFF, WebP). Scanned PDF pages and images are read with macOS's built-in text recognition (Apple Vision), entirely on your Mac. Only the pages without a text layer are scanned, so ordinary PDFs stay fast.

Scans and screenshots often contain personal details (your name, student ID, grades) or other people's. Anything in a file can be included in what's sent to your AI when you study, so crop or leave out what you don't want shared.

## Develop

Electron app in plain JavaScript, no framework, plus a small Swift helper (`ocr/main.swift`) for text recognition. It's compiled automatically by `npm start` and `npm run package`, which needs the Xcode command line tools (`xcode-select --install`).

```bash
npm install
npm start
```

Try every feature without an API key using the built-in fake AI and a separate test profile:

```bash
SB_MOCK_AI=1 SB_USERDATA=/tmp/sb-test npm start
```

| Path | What it is |
| --- | --- |
| `main.js` | Main process: window, saving, progress stats, spaced repetition, actions |
| `ai.js` | Claude / ChatGPT / Gemini calls, picked from the key |
| `features.js` | The prompts for every study mode |
| `ingest.js` | Text extraction and chunking with page/slide locations |
| `ocr/` | Swift helper: reads scanned pages and images with Apple Vision |
| `retrieval.js` | BM25 search used by the chat |
| `renderer/` | The interface; `views/` has one file per screen |
| `tools/` | Release script, the development fake AI, and the app icon (`icon.html`; rebuild with `npm run icon`) |
| `build/` | The generated app icon |

Release: bump `version` in `package.json`, then `npm run release`.
