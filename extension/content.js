// Hapaxio Autofill — détection du formulaire, bouton flottant, remplissage.
(() => {
  if (window.__hapaxioLoaded) return;
  window.__hapaxioLoaded = true;

  const SKIP_TYPES = new Set(["hidden", "submit", "button", "reset", "password", "search", "image", "checkbox", "radio", "file", "range", "color"]);

  const norm = (s) => (s || "").toString().toLowerCase().replace(/\s+/g, " ").trim();

  function isVisible(el) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== "hidden" && st.display !== "none";
  }

  function controlsIn(node) {
    return node.querySelectorAll("input, textarea, select");
  }

  // Texte qui décrit un champ : label, aria, placeholder, name, id, et le texte
  // du plus proche conteneur qui ne contient que ce champ.
  function describe(el) {
    const parts = [];
    if (el.id) {
      document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => parts.push(l.innerText));
    }
    const wrapLabel = el.closest("label");
    if (wrapLabel) parts.push(wrapLabel.innerText);
    const lb = el.getAttribute("aria-labelledby");
    if (lb) lb.split(/\s+/).forEach((id) => { const n = document.getElementById(id); if (n) parts.push(n.innerText); });
    ["aria-label", "placeholder", "name", "id", "title", "data-qa", "data-testid"].forEach((a) => {
      const v = el.getAttribute(a);
      if (v) parts.push(v.replace(/[_\-\[\]]+/g, " "));
    });
    if (parts.join("").trim().length < 3) {
      let node = el.parentElement;
      for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
        if (controlsIn(node).length > 1) break;
        const t = node.innerText;
        if (t && t.trim()) { parts.push(t.slice(0, 200)); break; }
      }
    }
    return norm(parts.join(" | "));
  }

  function keyFor(el, desc) {
    const ac = norm(el.getAttribute("autocomplete"));
    if (ac && HAPAXIO_AUTOCOMPLETE[ac]) return HAPAXIO_AUTOCOMPLETE[ac];
    if (el.type === "email") return "email";
    if (el.type === "tel") return "phone";
    for (const r of HAPAXIO_RULES) {
      if (r.textareaOnly && el.tagName !== "TEXTAREA") continue;
      if (r.re.test(desc) && !(r.ex && r.ex.test(desc))) return r.key;
    }
    return null;
  }

  function customAnswer(desc, profile) {
    for (const c of profile.custom || []) {
      if (c.keyword && c.answer && desc.includes(norm(c.keyword))) return c.answer;
    }
    return null;
  }

  // Setter natif + événements : indispensable pour React (Ashby, Lever, Greenhouse…)
  function setValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype
      : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    el.focus();
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.blur();
  }

  function fillSelect(el, value) {
    const v = norm(value);
    const opts = [...el.options];
    const hit = opts.find((o) => norm(o.text) === v || norm(o.value) === v)
      || opts.find((o) => norm(o.text).startsWith(v))
      || opts.find((o) => v.length > 2 && norm(o.text).includes(v));
    if (!hit) return false;
    setValue(el, hit.value);
    return true;
  }

  function mark(el, color) {
    el.style.outline = `2px solid ${color}`;
    el.style.outlineOffset = "1px";
  }

  // Groupes de boutons radio (ex. "Will you require sponsorship? Yes / No")
  function fillRadios(profile) {
    let n = 0;
    const groups = {};
    document.querySelectorAll('input[type="radio"]').forEach((r) => {
      if (r.name && isVisible(r)) (groups[r.name] = groups[r.name] || []).push(r);
    });
    for (const radios of Object.values(groups)) {
      if (radios.some((r) => r.checked)) continue;
      let container = radios[0].closest("fieldset") || radios[0].parentElement;
      for (let i = 0; i < 5 && container && !radios.every((r) => container.contains(r)); i++) container = container.parentElement;
      if (!container) continue;
      const legend = container.querySelector("legend, label, [class*=label], [class*=question]");
      const desc = norm((legend ? legend.innerText : container.innerText).slice(0, 300));
      const k = keyFor({ getAttribute: () => null, tagName: "INPUT", type: "radio" }, desc);
      const value = customAnswer(desc, profile) || (k ? hapaxioValueFor(k, profile) : null);
      if (!value) continue;
      const v = norm(value);
      const target = radios.find((r) => {
        const lbl = norm((r.closest("label") || document.querySelector(`label[for="${CSS.escape(r.id || "_")}"]`) || {}).innerText || r.value);
        return lbl === v || lbl.startsWith(v);
      });
      if (target) { target.click(); n++; }
    }
    return n;
  }

  // CV : injecte le PDF stocké localement dans l'input fichier
  async function fillResume(profile) {
    const cv = (await chrome.storage.local.get("cv")).cv;
    if (!cv) return 0;
    const inputs = [...document.querySelectorAll('input[type="file"]')];
    const target = inputs.find((i) => /resume|cv|curriculum/.test(describe(i))) || (inputs.length === 1 ? inputs[0] : null);
    if (!target || (target.files && target.files.length)) return 0;
    const bytes = Uint8Array.from(atob(cv.data), (c) => c.charCodeAt(0));
    const file = new File([bytes], cv.name, { type: cv.type || "application/pdf" });
    const dt = new DataTransfer();
    dt.items.add(file);
    target.files = dt.files;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return 1;
  }


  // ---------- Ask Mistral : agent Hapaxio pour les champs non remplis ----------
  const EEO = /gender|\bsex\b|race|ethnic|hispanic|latino|veteran|disabilit|sexual orientation|pronoun|transgender/;
  let askable = [];

  function questionText(el) {
    const parts = [];
    if (el.id) document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => parts.push(l.innerText));
    const wl = el.closest("label"); if (wl) parts.push(wl.innerText);
    const lb = el.getAttribute("aria-labelledby");
    if (lb) lb.split(/\s+/).forEach((id) => { const n = document.getElementById(id); if (n) parts.push(n.innerText); });
    if (el.getAttribute("aria-label")) parts.push(el.getAttribute("aria-label"));
    if (!parts.join("").trim()) {
      let node = el.parentElement;
      for (let i = 0; i < 5 && node; i++, node = node.parentElement) {
        if (controlsIn(node).length > 1) break;
        if (node.innerText && node.innerText.trim()) { parts.push(node.innerText); break; }
      }
    }
    if (!parts.join("").trim()) parts.push(el.placeholder || el.name || "");
    return parts.join(" ").replace(/\s+/g, " ").replace(/\*/g, "").trim().slice(0, 500);
  }

  function pageContext() {
    const info = jobInfo();
    const main = document.querySelector("main, article, [class*=description], [id*=description], #content") || document.body;
    return { ...info, description: (main.innerText || "").slice(0, 6000) };
  }

  function canAsk(el) {
    if (!["TEXTAREA", "SELECT"].includes(el.tagName) && !["text", "", "url", "number", "date"].includes(el.type)) return false;
    return !EEO.test(norm(questionText(el)));
  }

  async function askMistral(el, btn) {
    btn.textContent = "⏳ Mistral réfléchit…"; btn.disabled = true;
    const field_type = el.tagName === "TEXTAREA" ? "textarea" : el.tagName === "SELECT" ? "select" : "text";
    const options = field_type === "select" ? [...el.options].map((o) => o.text.trim()).filter(Boolean).filter((t) => !/^(select|choose|--)/i.test(t)) : [];
    const r = await chrome.runtime.sendMessage({
      type: "ask-agent",
      payload: { question: questionText(el), field_type, options, max_length: el.maxLength > 0 ? el.maxLength : undefined, page: pageContext() }
    });
    btn.disabled = false;
    if (!r || !r.ok) { btn.textContent = "✨ Ask Mistral"; toast(`Mistral : ${r ? r.error : "erreur"} `, true); return false; }
    const { answer, need_info } = r.result;
    if (need_info) { btn.textContent = "✨ Ask Mistral"; mark(el, "#f59e0b"); toast(`🤔 Mistral a besoin d'une info : ${need_info}`, true); return false; }
    const ok = field_type === "select" ? fillSelect(el, answer) : (setValue(el, answer), true);
    if (ok) { mark(el, "#8b5cf6"); btn.textContent = "↻ Regénérer"; }
    else { btn.textContent = "✨ Ask Mistral"; toast(`Réponse non applicable : ${answer}`, true); }
    return ok;
  }

  function addAskButton(el) {
    if (el.__hapaxioAsk) return;
    const host = document.createElement("span");
    host.style.cssText = "display:inline-block;margin:4px 0 4px 6px;vertical-align:middle";
    const sr = host.attachShadow({ mode: "open" });
    sr.innerHTML = `<style>button{font:600 12px system-ui;background:#ff7000;color:#fff;border:0;border-radius:999px;padding:5px 10px;cursor:pointer}button:hover{background:#e05f00}button:disabled{opacity:.7;cursor:wait}</style><button type="button">✨ Ask Mistral</button>`;
    const btn = sr.querySelector("button");
    btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); askMistral(el, btn); };
    el.insertAdjacentElement("afterend", host);
    el.__hapaxioAsk = btn;
    askable.push(el);
  }

  async function askAll(barBtn) {
    const todo = askable.filter((el) => el.isConnected && (el.tagName === "SELECT" ? el.selectedIndex <= 0 : !el.value));
    let n = 0;
    for (let i = 0; i < todo.length; i++) {
      barBtn.textContent = `⏳ Mistral ${i + 1}/${todo.length}…`;
      if (await askMistral(todo[i], todo[i].__hapaxioAsk)) n++;
    }
    barBtn.textContent = "✨ Ask Mistral (tout)";
    toast(`✨ Mistral a rempli ${n}/${todo.length} champ(s) — relis avant d'envoyer`);
  }

  async function fill() {
    const { profile = {} } = await chrome.storage.local.get("profile");
    if (!profile.email && !profile.first_name) {
      toast("Profil vide : ouvre les options de l'extension pour le remplir.", true);
      return { filled: 0 };
    }
    let filled = 0, missing = 0;
    for (const el of controlsIn(document)) {
      if (el.disabled || el.readOnly || SKIP_TYPES.has(el.type) || !isVisible(el)) continue;
      if (el.tagName !== "SELECT" && el.value) continue; // ne jamais écraser
      const desc = describe(el);
      const key = keyFor(el, desc);
      const value = customAnswer(desc, profile) || (key ? hapaxioValueFor(key, profile) : null);
      let ok = false;
      if (value) {
        if (el.tagName === "SELECT") ok = el.selectedIndex <= 0 && fillSelect(el, value);
        else { setValue(el, value); ok = true; }
      }
      if (ok) { mark(el, "#22c55e"); filled++; continue; }
      if (canAsk(el)) addAskButton(el);
      if ((el.required || el.getAttribute("aria-required") === "true") && !el.value) { mark(el, "#f59e0b"); missing++; }
    }
    filled += fillRadios(profile);
    filled += await fillResume(profile);
    if (filled) {
      toast(`✅ ${filled} champ(s) rempli(s)` + (missing ? ` · ${missing} obligatoire(s) à compléter (en orange)` : ""));
      logApplication("draft");
    }
    if (askable.length) {
      const bar = ui().getElementById("bar");
      if (!bar.querySelector("#ask")) {
        const b = document.createElement("button");
        b.className = "b m"; b.id = "ask"; b.textContent = "✨ Ask Mistral (tout)";
        b.onclick = () => askAll(b);
        bar.prepend(b);
      }
      toast(`✨ ${askable.length} champ(s) inconnu(s) : clique « Ask Mistral » à côté, ou « Ask Mistral (tout) »`);
    }
    return { filled, missing };
  }

  // Suivi des candidatures dans Hapaxio
  let logged = false;
  function jobInfo() {
    const h = location.hostname, seg = location.pathname.split("/").filter(Boolean);
    let ats = "other", company = "";
    if (/greenhouse\.io/.test(h)) { ats = "greenhouse"; company = seg[0]; }
    else if (/lever\.co/.test(h)) { ats = "lever"; company = seg[0]; }
    else if (/ashbyhq\.com/.test(h)) { ats = "ashby"; company = seg[0]; }
    else if (/workable\.com/.test(h)) { ats = "workable"; company = seg[0]; }
    else if (/myworkdayjobs\.com/.test(h)) { ats = "workday"; company = h.split(".")[0]; }
    else if (/welcometothejungle/.test(h)) { ats = "wttj"; company = seg[2]; }
    const og = (p) => document.querySelector(`meta[property="og:${p}"]`)?.content;
    company = company || og("site_name") || h.replace(/^www\.|^jobs\.|^careers\./, "");
    const title = document.querySelector("h1")?.innerText?.trim() || og("title") || document.title;
    return { url: (top === self ? location.href : document.referrer || location.href).split("?")[0], company: decodeURIComponent(company || ""), job_title: (title || "").slice(0, 200), ats };
  }
  function logApplication(status) {
    if (status === "draft" && logged) return;
    logged = true;
    chrome.runtime.sendMessage({ type: "log-application", app: { ...jobInfo(), status } });
  }
  document.addEventListener("submit", () => { if (logged) logApplication("submitted"); }, true);

  // UI (shadow DOM pour ne pas être cassé par le CSS du site)
  let host, root;
  function ui() {
    if (host) return root;
    host = document.createElement("div");
    host.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147483647";
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .b{font:600 14px system-ui;background:#111827;color:#fff;border:0;border-radius:999px;padding:12px 18px;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25)}
      .b:hover{background:#4f46e5}.m{background:#ff7000;margin-right:6px}.m:hover{background:#e05f00}.x{margin-left:6px;background:#374151;padding:12px 12px}
      .t{font:13px system-ui;background:#111827;color:#fff;border-radius:10px;padding:10px 14px;margin-bottom:8px;max-width:320px;box-shadow:0 6px 20px rgba(0,0,0,.25)}
      .t.e{background:#b45309}</style><div id="toasts"></div><div id="bar"></div>`;
    document.documentElement.appendChild(host);
    return root;
  }
  function toast(msg, err) {
    const r = ui(), t = document.createElement("div");
    t.className = "t" + (err ? " e" : "");
    t.textContent = msg;
    r.getElementById("toasts").appendChild(t);
    setTimeout(() => t.remove(), 6000);
  }
  function showButton() {
    const bar = ui().getElementById("bar");
    if (bar.childElementCount || sessionStorage.getItem("hapaxio-hidden")) return;
    bar.innerHTML = `<button class="b" id="go">⚡ Remplir avec Hapaxio</button><button class="b x" id="no" title="Masquer">×</button>`;
    bar.querySelector("#go").onclick = fill;
    bar.querySelector("#no").onclick = () => { bar.innerHTML = ""; sessionStorage.setItem("hapaxio-hidden", "1"); };
  }

  // Détection : un formulaire avec email + plusieurs champs, ou un upload de CV
  function looksLikeApplication() {
    const ctrls = [...controlsIn(document)].filter((e) => !SKIP_TYPES.has(e.type) && isVisible(e));
    if (ctrls.length < 3) return false;
    const hasEmail = ctrls.some((e) => keyFor(e, describe(e)) === "email");
    const hasCv = [...document.querySelectorAll('input[type="file"]')].some((i) => /resume|cv|curriculum/.test(describe(i)));
    return hasEmail || hasCv;
  }
  let timer;
  const check = () => { clearTimeout(timer); timer = setTimeout(() => { if (looksLikeApplication()) showButton(); }, 600); };
  check();
  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg.type === "fill") { fill().then(reply); return true; }
  });
})();
