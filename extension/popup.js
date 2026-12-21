const $ = (id) => document.getElementById(id);
const msg = (t) => ($("msg").textContent = t);

(async () => {
  const { hapaxio = {}, profile = {} } = await chrome.storage.local.get(["hapaxio", "profile"]);
  $("status").textContent = (hapaxio.token ? "Connecté à agents-hub" : "Mode local (non connecté)")
    + (profile.first_name ? ` · profil de ${profile.first_name}` : " · profil vide");
})();

$("fill").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    const r = await chrome.tabs.sendMessage(tab.id, { type: "fill" });
    msg(r && r.filled ? `${r.filled} champ(s) rempli(s).` : "Aucun champ reconnu ici.");
  } catch {
    msg("Recharge la page puis réessaie.");
  }
};

$("sync").onclick = async () => {
  msg("Synchro…");
  const r = await chrome.runtime.sendMessage({ type: "pull" });
  msg(r.ok ? (r.result ? "Profil à jour depuis agents-hub." : "Aucun profil dans agents-hub : enregistre-le depuis les options.") : r.error);
};

$("opts").onclick = () => chrome.runtime.openOptionsPage();
