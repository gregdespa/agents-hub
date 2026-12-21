const $ = (id) => document.getElementById(id);
const toast = (t) => { const e = $("toast"); e.textContent = t; e.style.display = "block"; setTimeout(() => (e.style.display = "none"), 3500); };
const esc = (s) => (s || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

const ABOUT_ME = self.LOCAL_ABOUT_ME || "";

// Valeurs de départ, uniquement si le profil est vide (profile.local.js, facultatif)
const DEFAULTS = self.LOCAL_DEFAULTS || { about_me: ABOUT_ME };

function renderFields(profile) {
  const groups = {};
  HAPAXIO_FIELDS.forEach((f) => (groups[f.group] = groups[f.group] || []).push(f));
  $("fields").innerHTML = Object.entries(groups).map(([g, fs]) => `
    <h2>${g}</h2><div class="grid">${fs.map((f) => `
      <label class="${f.textarea ? "full" : ""}">${f.label}
        ${f.textarea ? `<textarea data-key="${f.key}"${f.big ? ' style="min-height:420px"' : ""}>${esc(profile[f.key])}</textarea>`
                     : `<input data-key="${f.key}" value="${esc(profile[f.key])}">`}
      </label>`).join("")}</div>`).join("");
}

function addCustomRow(c = {}) {
  const row = document.createElement("div");
  row.className = "custom";
  row.innerHTML = `<input placeholder="mot-clé" value="${esc(c.keyword)}"><textarea placeholder="réponse" style="min-height:40px">${esc(c.answer)}</textarea><button title="Supprimer">×</button>`;
  row.querySelector("button").onclick = () => row.remove();
  $("custom").appendChild(row);
}

function readProfile() {
  const p = {};
  document.querySelectorAll("[data-key]").forEach((e) => { if (e.value.trim()) p[e.dataset.key] = e.value.trim(); });
  p.custom = [...document.querySelectorAll(".custom")]
    .map((r) => ({ keyword: r.children[0].value.trim(), answer: r.children[1].value.trim() }))
    .filter((c) => c.keyword && c.answer);
  return p;
}

async function render() {
  const { profile, cv, hapaxio = {} } = await chrome.storage.local.get(["profile", "cv", "hapaxio"]);
  const p = profile && Object.keys(profile).length ? { about_me: ABOUT_ME, ...profile } : DEFAULTS;
  renderFields(p);
  $("custom").innerHTML = "";
  (p.custom || []).forEach(addCustomRow);
  $("cvName").textContent = cv ? `Actuel : ${cv.name}` : "Aucun CV enregistré";
  $("sbStatus").textContent = hapaxio.token ? `✅ Connecté à agents-hub (${hapaxio.url})` : "Non connecté à agents-hub : le profil reste uniquement dans ce navigateur et « Ask Mistral » est indisponible.";
  $("hxUrl").value = hapaxio.url || "";
  $("cfId").value = hapaxio.cfId || "";
}

$("addCustom").onclick = () => addCustomRow();

$("cv").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const buf = new Uint8Array(await f.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  await chrome.storage.local.set({ cv: { name: f.name, type: f.type, data: btoa(bin) } });
  $("cvName").textContent = `Actuel : ${f.name}`;
  toast("CV enregistré");
};

$("save").onclick = async () => {
  await chrome.storage.local.set({ profile: readProfile() });
  const { hapaxio = {} } = await chrome.storage.local.get("hapaxio");
  if (hapaxio.token) {
    const r = await chrome.runtime.sendMessage({ type: "push" });
    toast(r.ok ? "Enregistré et synchronisé avec agents-hub ✅" : `Enregistré localement · ${r.error}`);
  } else toast("Enregistré localement ✅");
};

$("login").onclick = async () => {
  const r = await chrome.runtime.sendMessage({
    type: "connect", url: $("hxUrl").value.trim(), token: $("hxToken").value.trim(),
    cfId: $("cfId").value.trim(), cfSecret: $("cfSecret").value.trim()
  });
  $("hxToken").value = "";
  $("cfSecret").value = "";
  if (!r.ok) { await chrome.runtime.sendMessage({ type: "disconnect" }); render(); return toast(r.error); }
  const pulled = await chrome.runtime.sendMessage({ type: "pull" });
  if (pulled.ok && !pulled.result) await chrome.runtime.sendMessage({ type: "push" }); // 1re fois : envoie le profil local
  toast("Connecté à agents-hub ✅");
  render();
};

$("pull").onclick = async () => {
  const r = await chrome.runtime.sendMessage({ type: "pull" });
  toast(r.ok ? (r.result ? "Profil récupéré ✅" : "Aucun profil dans agents-hub") : r.error);
  render();
};

$("logout").onclick = async () => { await chrome.runtime.sendMessage({ type: "disconnect" }); toast("Déconnecté"); render(); };

render();
