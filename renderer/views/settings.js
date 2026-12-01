// Settings: AI key, study goals, appearance and privacy.
import { act, esc, $, $$, state, toast, applyTheme, refreshSidebar } from "../app.js";

export async function renderSettings(main) {
  const s = state.settings;
  main.innerHTML = `<div class="page" style="max-width:720px">
    <div class="page-head"><h1>Settings</h1></div>
    <div class="stack">
      <section class="card" id="ai">
        <h2>AI key</h2>
        <p class="small muted">Study Buddy uses your own AI account. Paste a key from Claude, ChatGPT or Gemini; it's detected automatically, checked, and stored encrypted in your Mac's Keychain.</p>
        ${state.hasKey ? `<div class="callout" style="margin:10px 0"><span class="ico">✓</span><div><b>${esc(state.provider)} is connected.</b><div class="small">Paste a new key below to replace it.</div></div></div>` : ""}
        <form id="kf" style="margin-top:10px">
          <label for="key" class="field"><span>${state.hasKey ? "New key" : "Your API key"}</span></label>
          <div class="row" style="flex-wrap:nowrap;gap:8px">
            <input type="password" id="key" placeholder="sk-ant-…, sk-… or AIza…" autocomplete="off" spellcheck="false" style="flex:1;font-family:ui-monospace,Menlo,monospace" aria-describedby="key-msg">
            <button type="button" class="btn ghost" id="show-key" aria-pressed="false">Show</button>
            <button type="button" class="btn ghost" id="paste-key">Paste</button>
            <button type="submit" class="btn primary" id="save-key">Save</button>
          </div>
          <div id="key-msg" class="small" role="status" aria-live="polite" style="margin-top:8px;min-height:1.3em"></div>
        </form>
        <div class="small" style="margin-top:8px">Get a key: <a href="#" data-url="https://console.anthropic.com/settings/keys">Claude</a> · <a href="#" data-url="https://platform.openai.com/api-keys">ChatGPT</a> · <a href="#" data-url="https://aistudio.google.com/apikey">Gemini</a>${state.hasKey ? ` · <button class="link small" id="rm-key" style="color:var(--bad)">Remove key</button>` : ""}</div>
      </section>

      <section class="card">
        <h2>Study goals</h2>
        <div class="grid two" style="margin-top:12px">
          <label class="field"><span>Daily goal (minutes)</span><input type="number" id="goal" min="5" max="600" step="5" value="${s.dailyGoal}"><div class="help">Counted while you actively study in a course.</div></label>
          <label class="field"><span>New flashcards per day</span><input type="number" id="newpd" min="1" max="200" value="${s.newCardsPerDay}"><div class="help">Fewer new cards keeps daily reviews manageable.</div></label>
        </div>
      </section>

      <section class="card">
        <h2>Appearance</h2>
        <div class="row spread" style="margin-top:10px"><span>Theme</span><div class="seg" id="theme">${[["system", "Match Mac"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${s.theme === v}">${l}</button>`).join("")}</div></div>
        <label class="row spread" style="margin-top:12px"><span>Reduce motion<div class="small muted">Turns off card flips and other animations.</div></span><input type="checkbox" id="rm" ${s.reduceMotion ? "checked" : ""}></label>
      </section>

      <section class="card">
        <h2>Your data</h2>
        <p class="small">Your courses, material and progress are saved only on this Mac, in <code>~/Library/Application Support/Study Buddy/</code>. When you use a study tool, the relevant parts of your material are sent to your chosen AI and nowhere else. Removing a file from a course never touches the original on your Mac.</p>
        <p class="small muted">Study Buddy ${esc(state.version)} · <a href="#" data-url="https://github.com/nicolebackman/study-buddy">GitHub</a></p>
      </section>
    </div>
  </div>`;

  $$("[data-url]", main).forEach((a) => (a.onclick = (e) => { e.preventDefault(); act("openExternal", a.dataset.url); }));
  const keyIn = $("#key", main), status = $("#key-msg", main);
  const say = (text, tone) => { status.textContent = text; status.style.color = tone === "bad" ? "var(--bad)" : tone === "good" ? "var(--good)" : ""; };
  const guess = (k) => /^sk-ant-/.test(k) ? "Claude" : /^sk-/.test(k) ? "ChatGPT" : /^AIza/.test(k) ? "Gemini" : "";
  keyIn.oninput = () => { const k = keyIn.value.replace(/\s+/g, ""); say(!k ? "" : guess(k) ? `Looks like a ${guess(k)} key. Press Save to check it.` : "That doesn't look like a Claude (sk-ant-…), ChatGPT (sk-…) or Gemini (AIza…) key yet.", guess(k) || !k ? "" : "bad"); };
  $("#show-key", main).onclick = (e) => { const on = keyIn.type === "password"; keyIn.type = on ? "text" : "password"; e.target.textContent = on ? "Hide" : "Show"; e.target.setAttribute("aria-pressed", on); };
  $("#paste-key", main).onclick = async () => {
    const t = await act("readClipboard");
    if (!t) return say("Your clipboard is empty. Copy the key from your AI provider's page first.", "bad");
    keyIn.value = t; keyIn.oninput(); keyIn.focus();
  };
  $("#kf", main).onsubmit = async (e) => {
    e.preventDefault();
    const key = keyIn.value.trim();
    if (!key) { keyIn.focus(); return say("Paste your key into the field first.", "bad"); }
    const btn = $("#save-key", main); btn.disabled = true; btn.textContent = "Checking…"; say("Checking the key with your AI provider…");
    const r = await act("setKey", key);
    btn.disabled = false; btn.textContent = "Save";
    if (!r.ok) { say(r.error, "bad"); keyIn.focus(); return; }
    state.hasKey = true; state.provider = r.provider;
    toast(`${r.provider} connected. All study tools are unlocked.`);
    await refreshSidebar(); renderSettings(main);
  };
  const rmk = $("#rm-key", main);
  if (rmk) rmk.onclick = async () => { await act("setKey", ""); state.hasKey = false; state.provider = ""; toast("Key removed"); await refreshSidebar(); renderSettings(main); };

  const saveS = async (patch) => { state.settings = await act("saveSettings", patch); applyTheme(); };
  $("#goal", main).onchange = (e) => { const v = Math.max(5, Math.min(600, Number(e.target.value) || 25)); e.target.value = v; saveS({ dailyGoal: v }); toast("Saved"); };
  $("#newpd", main).onchange = (e) => { const v = Math.max(1, Math.min(200, Number(e.target.value) || 20)); e.target.value = v; saveS({ newCardsPerDay: v }); toast("Saved"); };
  $$("#theme button", main).forEach((b) => (b.onclick = () => { $$("#theme button", main).forEach((x) => x.setAttribute("aria-pressed", x === b)); saveS({ theme: b.dataset.v }); }));
  $("#rm", main).onchange = (e) => saveS({ reduceMotion: e.target.checked });
}
