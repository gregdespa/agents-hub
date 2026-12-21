// Hapaxio Autofill — service worker : raccourci clavier + appels à agents-hub.
// Routes /extension/* (orchestrator/extension.py), protégées par le jeton EXTENSION_TOKEN collé dans les options.
// Derrière Cloudflare Access, un service token (Client ID / Secret) accompagne chaque appel.

async function cfg() {
  const { hapaxio = {} } = await chrome.storage.local.get("hapaxio");
  return { url: (hapaxio.url || "").replace(/\/$/, ""), token: hapaxio.token || "", cfId: hapaxio.cfId || "", cfSecret: hapaxio.cfSecret || "" };
}

async function api(path, opts = {}) {
  const { url, token, cfId, cfSecret } = await cfg();
  if (!url || !token) throw new Error("Pas connecté à agents-hub : renseigne l'URL et le jeton dans les options");
  const access = cfId && cfSecret ? { "CF-Access-Client-Id": cfId, "CF-Access-Client-Secret": cfSecret } : {};
  const r = await fetch(`${url}/extension/${path}`, {
    ...opts,
    redirect: "manual", // Access renvoie vers sa page de connexion si le service token manque
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...access, ...(opts.headers || {}) }
  });
  if (r.type === "opaqueredirect" || r.status === 302) throw new Error("Bloqué par Cloudflare Access : renseigne le service token dans les options");
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) throw new Error("Jeton refusé par agents-hub");
  if (!r.ok) throw new Error(j.detail || j.error || `agents-hub ${r.status}`);
  return j;
}

async function pullProfile() {
  const { profile } = await api("profile");
  if (profile && Object.keys(profile).length) {
    await chrome.storage.local.set({ profile, profileSyncedAt: new Date().toISOString() });
    return profile;
  }
  return null;
}

async function pushProfile() {
  const { profile = {} } = await chrome.storage.local.get("profile");
  await api("profile", { method: "PUT", body: JSON.stringify({ profile }) });
}

async function logApplication(app) {
  await api("applications", {
    method: "POST",
    body: JSON.stringify({ ...app, status: app.status === "submitted" ? "applied" : "applying" })
  });
}

async function askAgent(payload) {
  return api("ask", { method: "POST", body: JSON.stringify(payload) });
}

async function connect(url, token, cfId = "", cfSecret = "") {
  await chrome.storage.local.set({ hapaxio: { url: (url || "").replace(/\/$/, ""), token, cfId, cfSecret } });
  await api("profile"); // vérifie le jeton
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const run = (p) => { p.then((r) => reply({ ok: true, result: r })).catch((e) => reply({ ok: false, error: e.message })); return true; };
  switch (msg.type) {
    case "connect": return run(connect(msg.url, msg.token, msg.cfId, msg.cfSecret));
    case "disconnect": return run(chrome.storage.local.remove("hapaxio"));
    case "pull": return run(pullProfile());
    case "push": return run(pushProfile());
    case "ask-agent": return run(askAgent(msg.payload));
    case "log-application": return run(logApplication(msg.app).catch(() => null)); // silencieux hors connexion
  }
});

// Raccourci Alt+Shift+F
chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== "fill-form") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: "fill" }).catch(() => {});
});

// Dernière version du profil au démarrage du navigateur
chrome.runtime.onStartup.addListener(() => pullProfile().catch(() => {}));
