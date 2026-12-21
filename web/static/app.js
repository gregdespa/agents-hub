// agents-hub — app web installable (PWA). Aucune dépendance. Tout texte venant des agents passe par textContent.
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return node;
};

const INBOX = "inbox";
const STATUS_LABEL = { pending: "En attente", executed: "Envoyé", rejected: "Refusé", failed: "Échec", approved: "Validé" };
const state = {
  token: localStorage.getItem("agents-hub-token") || "",
  conversation: localStorage.getItem("agents-hub-conv") || newId(),
  agents: [],
  busy: false,
  approvalStatus: "pending",
  graphMode: "entity",
  pushKey: null,
  images: [],
};

function newId() {
  return "web-" + (crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14));
}
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const fmtTime = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
};
const eur = (v) => `${(v || 0).toFixed(2).replace(".", ",")} €`;

// API

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (options.body) headers["Content-Type"] = "application/json";
  const res = await fetch(path, { ...options, headers, credentials: "same-origin" });
  if (res.status === 401) askToken();
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).detail || detail; } catch {}
    throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
  }
  return res;
}
const getJSON = async (path) => (await api(path)).json();
const postJSON = async (path, body) => (await api(path, { method: "POST", body: JSON.stringify(body || {}) })).json();

function askToken() {
  const sheet = $("#token-sheet");
  if (!sheet.open) sheet.showModal();
}
$("#token-form").addEventListener("submit", () => {
  state.token = $("#token-input").value.trim();
  localStorage.setItem("agents-hub-token", state.token);
  boot();
});

function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 3200);
}

// Feuilles
$$("dialog [data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
$$("dialog.sheet").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));

// Hauteur visible et clavier mobile : le composer reste au-dessus du clavier.
function fitViewport() {
  const vv = window.visualViewport;
  const h = vv ? vv.height : window.innerHeight;
  document.documentElement.style.setProperty("--app-h", `${h}px`);
  document.body.classList.toggle("kb", !!vv && window.innerHeight - h > 120);
  if (vv) window.scrollTo(0, 0);
}
window.visualViewport?.addEventListener("resize", fitViewport);
window.addEventListener("resize", fitViewport);
fitViewport();

// Navigation

$$(".dock-item").forEach((btn) => btn.addEventListener("click", () => show(btn.dataset.view)));
function show(view) {
  $$(".dock-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  ({ approvals: loadApprovals, agents: loadAgents, usage: loadUsage, integrations: loadIntegrations }[view] || (() => {}))();
}

// Ouvre une URL interne (lien de notification) : ?conversation=…, ?approval=…, ?view=…
async function openUrl(url) {
  const u = new URL(url, location.origin);
  const conv = u.searchParams.get("conversation");
  const approval = u.searchParams.get("approval");
  const view = u.searchParams.get("view");
  history.replaceState(null, "", "/");
  if (approval) {
    show("approvals");
    await focusApproval(approval);
  } else if (conv) {
    show("chat");
    await openConversation(conv);
  } else if (view) {
    show(view);
  }
}

// Conversations

const thread = $("#thread");
const input = $("#input");

function setConversation(id) {
  state.conversation = id;
  localStorage.setItem("agents-hub-conv", id);
  $("#conv-title").textContent = id === INBOX ? "Boîte de réception" : (setConversation.titles?.[id] || "Conversation");
}

async function openConversation(id) {
  setConversation(id);
  thread.replaceChildren();
  try {
    const msgs = await getJSON(`/conversations/${encodeURIComponent(id)}/messages`);
    for (const m of msgs) thread.append(messageNode(m));
  } catch (err) { toast(err.message); }
  if (!thread.children.length) emptyState();
  scrollDown();
}

function newConversation() {
  setConversation(newId());
  $("#conv-title").textContent = "Nouvelle conversation";
  thread.replaceChildren();
  emptyState();
}

function messageNode(m) {
  if (m.role === "user") return el("div", { class: "msg user", text: m.content });
  return el("div", { class: "msg agent glass" },
    el("div", { class: "who", text: `${agentName(m.agent) || "Agent"} · ${fmtTime(m.ts)}` }),
    el("div", { class: "body", text: m.content }));
}

$("#conv-btn").addEventListener("click", openConvSheet);
$("#new-chat").addEventListener("click", () => { newConversation(); $("#conv-sheet").close(); input.focus(); });

async function openConvSheet() {
  const list = $("#conv-list");
  $("#conv-sheet").showModal();
  list.replaceChildren(el("p", { class: "subtle", text: "Chargement…" }));
  try {
    const items = await getJSON("/conversations");
    setConversation.titles = {};
    list.replaceChildren(...items.map((c) => {
      const title = c.id === INBOX ? "Boîte de réception" : (agentName(c.agent) || "Conversation");
      setConversation.titles[c.id] = title;
      return el("button", {
        class: `conv-item${c.id === state.conversation ? " current" : ""}`, type: "button",
        onclick: async () => { $("#conv-sheet").close(); show("chat"); await openConversation(c.id); },
      },
      el("b", { text: title }),
      el("span", { text: c.preview || (c.id === INBOX ? "Résultats des agents planifiés et brief du matin." : "") }),
      c.updated_at ? el("small", { text: fmtTime(c.updated_at) }) : null);
    }));
  } catch (err) { list.replaceChildren(el("p", { class: "subtle", text: err.message })); }
}

function emptyState() {
  if (thread.children.length) return;
  const ideas = ["Qu'est-ce que j'ai à faire aujourd'hui ?", "Résume mes DM Instagram non lus", "@dev relis mon dernier commit", "/large Prépare mon plan de révision"];
  thread.append(el("div", { class: "empty" },
    el("h2", { text: "Que puis-je faire pour toi ?" }),
    el("p", { class: "subtle", text: "Le routeur choisit l'agent et le modèle ; @agent ou /large pour forcer." }),
    el("div", { class: "chips" }, el("button", { class: "chip glass", type: "button", text: "Brief du jour",
      onclick: async () => { try { await postJSON("/brief/run"); toast("Brief en préparation : il arrive dans la Boîte de réception"); } catch (err) { toast(err.message); } } }),
    ideas.map((q) => el("button", { class: "chip glass", text: q, type: "button", onclick: () => { input.value = q; send(); } })))
  ));
}

function autosize() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 160) + "px";
}
input.addEventListener("input", autosize);
input.addEventListener("keydown", (e) => {
  // Entrée envoie sur ordinateur ; sur téléphone, le bouton d'envoi (Entrée ajoute une ligne).
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); send(); }
});
input.addEventListener("focus", () => setTimeout(scrollDown, 250));
$("#composer").addEventListener("submit", (e) => { e.preventDefault(); send(); });

function scrollDown() { thread.scrollTop = thread.scrollHeight; }

async function send() {
  const text = input.value.trim();
  if ((!text && !state.images.length) || state.busy) return;
  state.busy = true;
  $("#send").disabled = true;
  $(".empty", thread)?.remove();
  input.value = "";
  autosize();
  const images = state.images.splice(0);
  renderAttachments();
  thread.append(el("div", { class: "msg user", text: text || "(image)" }));

  const meta = el("div", { class: "meta" });
  const body = el("div", { class: "body cursor" });
  const tools = el("div", { class: "tools" });
  const extra = el("div");
  const foot = el("div", { class: "foot" });
  thread.append(el("div", { class: "msg agent glass" }, meta, body, tools, extra, foot));
  scrollDown();

  const toolNodes = new Map();
  try {
    const res = await api("/chat", {
      method: "POST",
      body: JSON.stringify({
        text: text || "Regarde cette image.",
        images: images.map(({ media_type, data }) => ({ media_type, data })),
        conversation: state.conversation,
        agent: $("#agent-select").value || null,
        model: $("#model-select").value || null,
      }),
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const chunk = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        if (chunk.startsWith("data: ")) handle(JSON.parse(chunk.slice(6)));
      }
    }
  } catch (err) {
    body.textContent += `\n${err.message}`;
  } finally {
    body.classList.remove("cursor");
    state.busy = false;
    $("#send").disabled = false;
    refreshBadges();
  }

  function handle(ev) {
    switch (ev.type) {
      case "route":
        meta.append(el("span", { class: "tag", text: agentName(ev.agent) }));
        if ($("#conv-title").textContent === "Nouvelle conversation") $("#conv-title").textContent = agentName(ev.agent);
        break;
      case "meta":
        meta.append(el("span", { class: "tag model", text: ev.model.replace("mistral-", "Mistral ") }));
        if (ev.kg_facts) meta.append(el("span", { class: "tag", text: `${ev.kg_facts} faits` }));
        if (ev.notice) meta.append(el("span", { class: "tag notice", text: ev.notice }));
        break;
      case "notice":
        meta.append(el("span", { class: "tag notice", text: ev.text }));
        break;
      case "text":
        body.textContent += ev.text;
        scrollDown();
        break;
      case "tool": {
        let node = toolNodes.get(ev.name);
        if (!node) { node = el("span", { class: "tool" }); toolNodes.set(ev.name, node); tools.append(node); }
        node.className = `tool ${ev.status}`;
        node.textContent = ev.name.replace("__", " · ");
        break;
      }
      case "approval": {
        const slot = el("div");
        extra.append(slot);
        getJSON(`/approvals/${ev.id}`)
          .then((a) => slot.replaceWith(approvalCard(a, true)))
          .catch(() => slot.replaceWith(approvalCard({ id: ev.id, connector: "", tool: ev.tool, summary: ev.summary, status: "pending" }, true)));
        scrollDown();
        break;
      }
      case "error":
        body.textContent += `\n${ev.message}`;
        break;
      case "done": {
        const cost = ev.cost_eur ? ` · ${ev.cost_eur < 0.01 ? "< 0,01" : ev.cost_eur.toFixed(2).replace(".", ",")} €` : "";
        foot.textContent = `${ev.tokens_in + ev.tokens_out} jetons${cost}`;
        break;
      }
    }
  }
}

function agentName(slug) {
  if (!slug) return "";
  if (slug === "brief") return "Brief";
  return state.agents.find((a) => a.slug === slug)?.name || slug;
}

// Dictée vocale (Voxtral) : on enregistre, puis le texte arrive dans la zone de saisie.

const mic = $("#mic");
let recorder = null;
if (navigator.mediaDevices?.getUserMedia && window.MediaRecorder) mic.hidden = false;
mic.addEventListener("click", async () => {
  if (recorder) { recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
    const chunks = [];
    recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      mic.classList.remove("rec");
      const mime = (recorder.mimeType || type || "audio/webm").split(";")[0];
      recorder = null;
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 1500) return toast("Enregistrement trop court");
      toast("Transcription…");
      try {
        const res = await api("/transcribe", { method: "POST", body: blob, headers: { "Content-Type": mime } });
        const { text } = await res.json();
        if (!text) return toast("Rien entendu");
        input.value = (input.value ? input.value + " " : "") + text;
        autosize();
        input.focus();
      } catch (err) { toast(err.message); }
    };
    recorder.start();
    mic.classList.add("rec");
  } catch { toast("Micro refusé : autorise-le dans les réglages du navigateur"); }
});

// Pièces jointes et partage : photos (envoyées au modèle) et PDF (texte extrait par OCR).

const attachments = $("#attachments");
function renderAttachments() {
  attachments.hidden = !state.images.length;
  attachments.replaceChildren(...state.images.map((im, i) => el("span", { class: "att" },
    el("img", { src: `data:${im.media_type};base64,${im.data}`, alt: "" }), im.name,
    el("button", { type: "button", "aria-label": "Retirer", text: "✕", onclick: () => { state.images.splice(i, 1); renderAttachments(); } }))));
}

async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
  return { media_type: "image/jpeg", data, name: file.name || "photo" };
}

async function addFiles(files) {
  for (const f of files) {
    try {
      if (f.type.startsWith("image/")) {
        if (state.images.length >= 4) { toast("4 images au maximum"); continue; }
        state.images.push(await shrinkImage(f));
      } else if (f.type === "application/pdf") {
        toast(`Lecture de ${f.name}…`);
        const res = await api("/extract", { method: "POST", body: f, headers: { "Content-Type": "application/pdf" } });
        const { text, truncated } = await res.json();
        input.value = `${input.value ? input.value + "\n\n" : ""}[PDF ${f.name}]\n${text}${truncated ? "\n[…suite tronquée]" : ""}\n\n`;
        autosize();
      } else toast(`${f.name} : format non pris en charge`);
    } catch (err) { toast(err.message); }
  }
  renderAttachments();
  input.focus();
}
$("#attach").addEventListener("click", () => $("#file-input").click());
$("#file-input").addEventListener("change", (e) => { addFiles([...e.target.files]); e.target.value = ""; });

// Menu Partager du téléphone (Android, ordinateur) : le service worker garde le partage, l'app le reprend ici.
async function takeShare() {
  const cache = await caches.open("agents-hub-share");
  const meta = await cache.match("/share-meta");
  if (!meta) return;
  const { text, files } = await meta.json();
  const list = [];
  for (const name of files) {
    const r = await cache.match(`/share-file/${encodeURIComponent(name)}`);
    if (r) list.push(new File([await r.blob()], name, { type: r.headers.get("content-type") || "" }));
  }
  for (const k of await cache.keys()) await cache.delete(k);
  newConversation();
  if (text) { input.value = text; autosize(); }
  await addFiles(list);
}

// Validations (cartes dans le fil et dans l'onglet Validations)

function approvalCard(a, inline = false) {
  const card = el("article", { class: `approval glass${inline ? " inline" : ""}`, "data-approval": a.id });
  const statusNode = el("span", { class: `status ${a.status}`, text: STATUS_LABEL[a.status] || a.status });
  const action = a.connector ? `${a.connector}:${a.tool}` : a.tool;
  card.append(el("div", { class: "card-head" },
    el("h2", { text: inline ? "Validation demandée" : `${agentName(a.agent)} · ${action}` }), statusNode));
  if (inline) card.append(el("p", { class: "subtle", text: action }));
  if (a.summary && typeof a.arguments?.text !== "string") card.append(el("p", { class: "subtle", text: a.summary }));
  let editor = null;
  if (a.arguments) {
    if (typeof a.arguments.text === "string" && a.status === "pending") {
      editor = el("textarea", { "aria-label": "Texte à envoyer" });
      editor.value = a.arguments.text;
      card.append(editor);
    } else if (typeof a.arguments.text === "string") {
      card.append(el("p", { text: a.arguments.text }));
    }
    card.append(el("details", {}, el("summary", { text: "Détails de l'action" }), el("pre", { text: JSON.stringify(a.arguments, null, 2) })));
  }
  if (a.result && a.status !== "pending") card.append(el("pre", { text: a.result }));
  if (a.status === "pending") {
    const approve = el("button", { class: "btn primary", text: "Valider", type: "button" });
    const reject = el("button", { class: "btn danger", text: "Refuser", type: "button" });
    const decide = async (decision) => {
      approve.disabled = reject.disabled = true;
      const payload = { decision };
      if (editor && a.arguments) payload.arguments = { ...a.arguments, text: editor.value };
      try {
        const out = await postJSON(`/approvals/${a.id}`, payload);
        toast(out.ok ? (decision === "approve" ? "Action exécutée" : "Demande refusée") : (out.error || "Échec"));
        const status = out.status || (out.ok ? "executed" : "failed");
        statusNode.className = `status ${status}`;
        statusNode.textContent = STATUS_LABEL[status] || status;
        approve.remove(); reject.remove(); editor?.setAttribute("readonly", "");
      } catch (err) {
        toast(err.message);
        approve.disabled = reject.disabled = false;
      }
      refreshBadges();
    };
    approve.addEventListener("click", () => decide("approve"));
    reject.addEventListener("click", () => decide("reject"));
    card.append(el("div", { class: "actions" }, reject, approve));
  }
  return card;
}

$$("#view-approvals .seg").forEach((b) =>
  b.addEventListener("click", () => {
    $$("#view-approvals .seg").forEach((x) => x.classList.toggle("active", x === b));
    state.approvalStatus = b.dataset.status;
    loadApprovals();
  })
);

async function loadApprovals() {
  const list = $("#approvals-list");
  try {
    const items = await getJSON(`/approvals?status=${state.approvalStatus}`);
    list.replaceChildren(...(items.length ? items.map((a) => approvalCard(a)) : [el("p", { class: "subtle", text: "Aucune demande." })]));
  } catch (err) { list.replaceChildren(el("p", { class: "subtle", text: err.message })); }
}

async function focusApproval(id) {
  const list = $("#approvals-list");
  try {
    const a = await getJSON(`/approvals/${encodeURIComponent(id)}`);
    const card = approvalCard(a);
    card.classList.add("focus");
    list.replaceChildren(card);
    card.scrollIntoView({ block: "start" });
  } catch (err) { toast(err.message); }
}

// Notifications

$("#bell").addEventListener("click", openNotifications);
$("#read-all").addEventListener("click", async () => {
  await postJSON("/notifications/read", {});
  await loadNotifications();
  refreshBadges();
});

async function openNotifications() {
  $("#notif-sheet").showModal();
  renderPushBox();
  await loadNotifications();
}

async function loadNotifications() {
  const list = $("#notif-list");
  try {
    const data = await getJSON("/notifications?limit=60");
    $("#notif-count").textContent = data.unread ? `${data.unread} non lue${data.unread > 1 ? "s" : ""}` : "Tout est lu";
    list.replaceChildren(...(data.items.length ? data.items.map((n) => el("button", {
      class: `notif-item${n.read ? "" : " unread"}`, type: "button",
      onclick: async () => {
        $("#notif-sheet").close();
        if (!n.read) postJSON("/notifications/read", { ids: [n.id] }).then(refreshBadges).catch(() => {});
        await openUrl(n.url);
      },
    }, el("b", { text: n.title }), el("span", { text: n.body }), el("small", { text: fmtTime(n.created_at) }))) : [el("p", { class: "subtle", text: "Aucune notification." })]));
  } catch (err) { list.replaceChildren(el("p", { class: "subtle", text: err.message })); }
}

async function refreshBadges() {
  try {
    const [n, approvals] = await Promise.all([getJSON("/notifications?limit=1"), getJSON("/approvals?status=pending")]);
    setBadge($("#notif-badge"), n.unread);
    setBadge($("#approvals-badge"), approvals.length);
    if ("setAppBadge" in navigator) (n.unread ? navigator.setAppBadge(n.unread) : navigator.clearAppBadge()).catch(() => {});
  } catch {}
}
function setBadge(node, count) {
  node.hidden = !count;
  node.textContent = count > 99 ? "99+" : String(count);
}

// Web Push : abonnement déclenché par un geste (exigence des navigateurs, et d'iOS en particulier).

function b64ToBytes(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function currentSubscription() {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager ? reg.pushManager.getSubscription() : null;
}

async function renderPushBox() {
  const box = $("#push-box");
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) {
    box.replaceChildren(isIOS() && !isStandalone()
      ? el("p", { text: "Sur iPhone, les notifications passent par l'app installée : touche Partager, puis « Sur l'écran d'accueil », et ouvre agents-hub depuis l'icône." })
      : el("p", { text: "Ce navigateur ne gère pas les notifications push. Elles restent visibles ici." }));
    return;
  }
  if (!state.pushKey) {
    try { state.pushKey = await getJSON("/push/vapid-public-key"); } catch { state.pushKey = { enabled: false }; }
  }
  if (!state.pushKey.enabled) {
    box.replaceChildren(el("p", { text: "Notifications push non configurées sur le serveur (clés VAPID). Elles restent visibles ici." }));
    return;
  }
  const sub = await currentSubscription();
  if (Notification.permission === "denied") {
    box.replaceChildren(el("p", { text: "Notifications bloquées : réautorise-les dans les réglages du navigateur ou de l'app." }));
  } else if (sub) {
    box.replaceChildren(el("p", { text: "Notifications activées sur cet appareil." }),
      el("button", { class: "btn small", type: "button", text: "Désactiver sur cet appareil", onclick: disablePush }));
  } else {
    box.replaceChildren(el("p", { text: "Reçois les validations, les résultats des agents et le brief du matin, même app fermée." }),
      el("button", { class: "btn primary", type: "button", text: "Activer les notifications", onclick: enablePush }));
  }
}

async function enablePush() {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { toast("Notifications refusées"); return renderPushBox(); }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(state.pushKey.key) });
    await postJSON("/push/subscribe", sub.toJSON());
    toast("Notifications activées");
  } catch (err) { toast(`Activation impossible : ${err.message}`); }
  renderPushBox();
}

async function disablePush() {
  const sub = await currentSubscription();
  if (sub) {
    await postJSON("/push/unsubscribe", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe();
  }
  toast("Notifications désactivées sur cet appareil");
  renderPushBox();
}

// Agents

async function loadAgents() {
  const grid = $("#agents-grid");
  try {
    const data = await getJSON("/agents");
    state.agents = data.agents;
    $("#agents-sub").textContent =
      `${data.agents.length} agents · connecteurs : ${data.connectors.join(", ") || "aucun"} · planification ${data.scheduler_enabled ? "active" : "désactivée"}`;
    grid.replaceChildren(...data.agents.map((a) => {
      const run = el("button", { class: "btn", text: "Lancer", type: "button" });
      run.addEventListener("click", async () => {
        run.disabled = true;
        try { await postJSON(`/agents/${a.slug}/run`, {}); toast(`${a.name} lancé : résultat dans la Boîte de réception`); }
        catch (err) { toast(err.message); }
        setTimeout(() => (run.disabled = false), 3000);
      });
      const talk = el("button", { class: "btn primary", text: "Discuter", type: "button" });
      talk.addEventListener("click", () => { $("#agent-select").value = a.slug; newConversation(); show("chat"); input.focus(); });
      return el("article", { class: "card glass" },
        el("div", { class: "card-head" }, el("h2", { text: a.name }), el("span", { class: "tag model", text: a.default_model.replace("mistral-", "") })),
        el("p", { class: "role", text: a.role }),
        el("div", { class: "row" },
          a.schedule.length ? el("span", { class: "tag", text: `planifié · ${a.schedule.join(", ")}` }) : null,
          a.connectors.map((c) => el("span", { class: `tag${a.missing.includes(c) ? " notice" : ""}`, text: a.missing.includes(c) ? `${c} (non configuré)` : c }))
        ),
        el("div", { class: "actions" }, run, talk)
      );
    }));
  } catch (err) { grid.replaceChildren(el("p", { class: "subtle", text: err.message })); }
}

function fillAgentSelect() {
  $("#agent-select").replaceChildren(el("option", { value: "", text: "Choix automatique" }), ...state.agents.map((a) => el("option", { value: a.slug, text: a.name })));
}

// Connecteurs : saisie des clés. Un champ vide garde la valeur actuelle ; rien de secret n'est prérempli.

$("#open-integrations").addEventListener("click", () => show("integrations"));
$("#back-agents").addEventListener("click", () => show("agents"));

function integrationCard(i) {
  const status = el("span", { class: `tag${i.active ? " model" : " notice"}`, text: i.active ? "Actif" : i.configured ? "Enregistré" : "À configurer" });
  const inputs = i.fields.map((f) => ({
    f,
    node: el("input", {
      type: f.secret ? "password" : "text", autocomplete: "off", spellcheck: "false", autocapitalize: "off",
      "aria-label": f.label, placeholder: f.set ? (f.secret ? `enregistrée ${f.value}` : f.value) : f.placeholder,
    }),
  }));
  const out = el("p", { class: "subtle", "aria-live": "polite" });
  const run = async (fn) => {
    try { await fn(); } catch (err) { out.textContent = err.message; }
  };
  const save = el("button", { class: "btn primary", type: "button", text: "Enregistrer", onclick: () => run(async () => {
    const values = {};
    for (const { f, node } of inputs) if (node.value.trim()) values[f.env] = node.value.trim();
    if (!Object.keys(values).length) { out.textContent = "Rien à enregistrer."; return; }
    const res = await api(`/integrations/${i.id}`, { method: "PUT", body: JSON.stringify({ values }) });
    inputs.forEach(({ node }) => (node.value = ""));
    card.replaceWith(integrationCard(await res.json()));
    toast(`${i.name} enregistré`);
  }) });
  const test = el("button", { class: "btn", type: "button", text: "Tester", onclick: () => run(async () => {
    out.textContent = "Test en cours…";
    const r = await postJSON(`/integrations/${i.id}/test`);
    out.textContent = (r.ok === true ? "✓ " : r.ok === false ? "✗ " : "") + r.detail;
  }) });
  const clear = el("button", { class: "btn danger", type: "button", text: "Retirer", onclick: () => run(async () => {
    if (!confirm(`Retirer les réglages ${i.name} ?`)) return;
    const res = await api(`/integrations/${i.id}`, { method: "DELETE" });
    card.replaceWith(integrationCard(await res.json()));
  }) });
  const card = el("article", { class: "card glass" },
    el("div", { class: "card-head" }, el("h2", { text: i.name }), status),
    el("p", { class: "role", text: i.description }),
    ...inputs.map(({ f, node }) => el("label", { class: "field" }, el("span", { text: f.label }), node)),
    i.help ? el("p", { class: "subtle", text: i.help }) : null,
    i.link ? el("a", { href: i.link, target: "_blank", rel: "noopener noreferrer", class: "subtle", text: "Ouvrir la page du service ↗" }) : null,
    out,
    el("div", { class: "actions" }, i.fields.some((f) => f.set) ? clear : null, test, save));
  return card;
}

// Comptes mail et agenda : autant de comptes Google (passerelle Apps Script) et Outlook que l'on veut.

async function mailCard() {
  const accounts = await getJSON("/mail/accounts");
  const out = el("p", { class: "subtle", "aria-live": "polite" });
  const zone = el("div");
  const card = el("article", { class: "card glass wide" },
    el("div", { class: "card-head" }, el("h2", { text: "Comptes mail et agenda" }),
      el("span", { class: `tag${accounts.length ? " model" : " notice"}`, text: accounts.length ? `${accounts.length} connecté${accounts.length > 1 ? "s" : ""}` : "Aucun compte" })),
    el("p", { class: "role", text: "Gmail, Google Agenda et Outlook, autant de comptes que tu veux. L'agent lit librement et crée des brouillons ; envoyer un mail, créer ou modifier un événement demande ta validation ; aucune suppression." }),
    el("ul", { class: "facts" }, accounts.map((a) => el("li", { class: "row-between" },
      el("span", { text: `${a.kind === "google" ? "Google" : "Outlook"} · ${a.label}${a.label !== a.email ? ` (${a.email})` : ""}` }),
      el("button", { class: "btn small danger", type: "button", text: "Retirer", onclick: async () => {
        if (!confirm(`Retirer ${a.label} ? L'agent n'y aura plus accès.`)) return;
        await api(`/mail/accounts/${a.id}`, { method: "DELETE" });
        card.replaceWith(await mailCard());
      } })))),
    zone, out,
    el("div", { class: "actions" },
      el("button", { class: "btn", type: "button", text: "Ajouter un compte Outlook", onclick: () => outlookFlow(zone, out, card) }),
      el("button", { class: "btn primary", type: "button", text: "Ajouter un compte Google", onclick: () => googleFlow(zone, out, card) })));
  return card;
}

async function googleFlow(zone, out, card) {
  out.textContent = "";
  const { token, script } = await postJSON("/mail/google/script");
  const code = el("textarea", { readonly: true, rows: 6, "aria-label": "Script à copier" });
  code.value = script;
  const label = el("input", { type: "text", placeholder: "Libellé (ex. Gmail perso)", "aria-label": "Libellé" });
  const url = el("input", { type: "url", placeholder: "https://script.google.com/macros/s/…/exec", "aria-label": "URL de l'application Web" });
  zone.replaceChildren(
    el("ol", { class: "steps" },
      el("li", { text: "Copie le script ci-dessous (il contient un jeton propre à ce compte)." }),
      el("li", {}, "Ouvre ", el("a", { href: "https://script.google.com/home/projects/create", target: "_blank", rel: "noopener noreferrer", text: "un nouveau projet Apps Script ↗" }), " avec le compte Google à connecter, remplace tout le code par le script, enregistre."),
      el("li", { text: "Déployer → Nouveau déploiement → Application Web ; Exécuter en tant que : Moi ; Accès : Tout le monde. Autorise l'accès demandé par Google." }),
      el("li", { text: "Colle ici l'URL qui finit par /exec, puis « Vérifier et ajouter »." })),
    code,
    el("button", { class: "btn small", type: "button", text: "Copier le script", onclick: async () => { await navigator.clipboard.writeText(script); toast("Script copié"); } }),
    el("label", { class: "field" }, el("span", { text: "Libellé" }), label),
    el("label", { class: "field" }, el("span", { text: "URL de l'application Web" }), url),
    el("button", { class: "btn primary", type: "button", text: "Vérifier et ajouter", onclick: async () => {
      out.textContent = "Vérification…";
      try {
        const res = await postJSON("/mail/google", { label: label.value.trim(), url: url.value.trim(), token });
        toast(`${res.email} connecté`);
        card.replaceWith(await mailCard());
      } catch (err) { out.textContent = err.message; }
    } }));
}

async function outlookFlow(zone, out, card) {
  const label = el("input", { type: "text", placeholder: "Libellé (ex. Outlook école)", "aria-label": "Libellé" });
  zone.replaceChildren(el("label", { class: "field" }, el("span", { text: "Libellé" }), label),
    el("button", { class: "btn primary", type: "button", text: "Obtenir un code de connexion", onclick: async () => {
      try {
        const s = await postJSON("/mail/outlook/start", { label: label.value.trim() });
        zone.replaceChildren(
          el("p", {}, "Ouvre ", el("a", { href: s.verification_uri, target: "_blank", rel: "noopener noreferrer", text: s.verification_uri }), " et saisis ce code, puis connecte le compte Outlook :"),
          el("p", { class: "code", text: s.user_code }),
          el("button", { class: "btn small", type: "button", text: "Copier le code", onclick: () => navigator.clipboard.writeText(s.user_code) }));
        out.textContent = "En attente de la connexion…";
        const timer = setInterval(async () => {
          try {
            const p = await getJSON(`/mail/outlook/pending/${s.id}`);
            if (p.status === "pending") return;
            clearInterval(timer);
            if (p.status === "done") { toast(`${p.email} connecté`); card.replaceWith(await mailCard()); }
            else out.textContent = p.status === "expired" ? "Code expiré : recommence." : `Échec : ${p.error}`;
          } catch (err) { clearInterval(timer); out.textContent = err.message; }
        }, 3000);
      } catch (err) { out.textContent = err.message; }
    } }));
}

async function loadIntegrations() {
  const grid = $("#integrations-grid");
  try { grid.replaceChildren(await mailCard(), ...(await getJSON("/integrations")).map(integrationCard)); }
  catch (err) { grid.replaceChildren(el("p", { class: "subtle", text: err.message })); }
}

// Graphe

$$("#graph-form .seg").forEach((b) =>
  b.addEventListener("click", () => {
    $$("#graph-form .seg").forEach((x) => x.classList.toggle("active", x === b));
    state.graphMode = b.dataset.mode;
  })
);
$("#graph-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#graph-q").value.trim();
  const out = $("#graph-out");
  if (!q) return;
  try {
    if (state.graphMode === "context") {
      const d = await getJSON(`/kg/search?q=${encodeURIComponent(q)}`);
      out.replaceChildren(el("article", { class: "card glass" },
        el("div", { class: "card-head" }, el("h2", { text: "Contexte injecté" }), el("span", { class: "subtle", text: `${d.facts} faits · ${Math.round(d.latency_ms)} ms` })),
        el("ul", { class: "facts" }, d.context.split("\n").map((l) => el("li", { text: l.replace(/^- /, "") })))));
    } else {
      const d = await getJSON(`/kg/entity?name=${encodeURIComponent(q)}`);
      if (!d || d.found === false) { out.replaceChildren(el("p", { class: "subtle", text: "Entité introuvable." })); return; }
      out.replaceChildren(el("article", { class: "card glass" },
        el("div", { class: "card-head" }, el("h2", { text: d.name }), el("span", { class: "tag", text: d.type })),
        d.summary ? el("p", { class: "role", text: d.summary }) : null,
        el("h2", { text: `Relations (${d.relations.length})` }),
        el("ul", { class: "facts" }, d.relations.map((r) => el("li", { class: "rel", text: `${r.source} —${r.type}→ ${r.target}${r.valid_to ? `  (jusqu'au ${r.valid_to})` : ""}` }))),
        d.recent_episodes?.length ? el("h2", { text: "Derniers épisodes" }) : null,
        el("ul", { class: "facts" }, (d.recent_episodes || []).map((x) => el("li", { text: `[${x.source} · ${x.date.slice(0, 10)}] ${x.text}` })))));
    }
  } catch (err) { out.replaceChildren(el("p", { class: "subtle", text: err.message })); }
});

// Coûts

function gauge(node, value, cap) {
  const ratio = cap ? Math.min(1, value / cap) : 0;
  const bar = el("div", { class: `bar${ratio >= 0.7 ? " hot" : ""}` }, el("i", { style: "width:0%" }));
  node.replaceChildren(el("div", { class: "value", text: eur(value) }), bar, el("div", { class: "subtle", text: `plafond ${eur(cap)} · ${Math.round(ratio * 100)} %` }));
  requestAnimationFrame(() => (bar.firstChild.style.width = `${ratio * 100}%`));
}

function spendChart(node, rows) {
  const totals = {};
  for (const r of rows) totals[r.day] = (totals[r.day] || 0) + r.cost_eur;
  const days = Object.keys(totals).sort();
  if (!days.length) { node.replaceChildren(el("p", { class: "subtle", text: "Aucune dépense enregistrée." })); return; }
  const max = Math.max(...Object.values(totals), 0.01);
  const W = 720, H = 170, pad = 22, step = (W - pad * 2) / days.length, bw = Math.max(4, step - 4);
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Dépense Mistral par jour");
  days.forEach((d, i) => {
    const x = pad + i * step, h = (totals[d] / max) * (H - pad * 2);
    const r = document.createElementNS(ns, "rect");
    Object.entries({ x, y: H - pad - h, width: bw, height: Math.max(h, 1), rx: 3, fill: "#64d2ff" }).forEach(([k, v]) => r.setAttribute(k, v));
    const t = document.createElementNS(ns, "title");
    t.textContent = `${d} : ${eur(totals[d])}`;
    r.append(t);
    svg.append(r);
    if (i % Math.ceil(days.length / 6) === 0) {
      const label = document.createElementNS(ns, "text");
      label.setAttribute("x", x); label.setAttribute("y", H - 6); label.textContent = d.slice(5);
      svg.append(label);
    }
  });
  node.replaceChildren(svg);
}

async function loadUsage() {
  try {
    const u = await getJSON("/usage");
    gauge($("#gauge-day"), u.today_eur, u.daily_cap_eur);
    gauge($("#gauge-month"), u.month_eur, u.monthly_cap_eur);
    spendChart($("#spend-chart"), u.by_day);
  } catch (err) { $("#spend-chart").replaceChildren(el("p", { class: "subtle", text: err.message })); }
}

// Démarrage

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "open") openUrl(e.data.url);
    if (e.data?.type === "notification") refreshBadges();
  });
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshBadges(); });

async function boot() {
  try {
    state.agents = (await getJSON("/agents")).agents;
    fillAgentSelect();
  } catch { return; }
  const params = new URLSearchParams(location.search);
  if (params.has("share")) {
    history.replaceState(null, "", "/");
    await takeShare().catch((err) => toast(err.message));
    refreshBadges();
    return;
  }
  if (params.has("conversation") || params.has("approval") || params.has("view")) {
    await openUrl(location.href);
  } else {
    await openConversation(state.conversation);
  }
  refreshBadges();
  clearInterval(boot.timer);
  boot.timer = setInterval(refreshBadges, 30_000);
}

boot();
