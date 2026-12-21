// Service worker d'agents-hub : notifications Web Push et cache minimal de l'interface.
// Les réponses de l'API ne sont jamais mises en cache (données personnelles, toujours fraîches).
"use strict";

const SHELL = "agents-hub-shell-v6";
const SHELL_FILES = ["/", "/static/app.css?v=6", "/static/app.js?v=6", "/manifest.webmanifest", "/static/icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL)
      .then((cache) => cache.addAll(SHELL_FILES.map((u) => new Request(u, { credentials: "include" }))))
      .catch(() => {}) // derrière Cloudflare Access, une page de connexion peut répondre : on n'insiste pas
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Partage depuis le menu du téléphone : on garde texte et fichiers, puis l'app les reprend (/?share=1).
async function handleShare(request) {
  try {
    const form = await request.formData();
    const cache = await caches.open("agents-hub-share");
    const text = ["title", "text", "url"].map((k) => form.get(k)).filter(Boolean).join("\n");
    const names = [];
    for (const f of form.getAll("files")) {
      if (!(f instanceof File)) continue;
      names.push(f.name);
      await cache.put(`/share-file/${encodeURIComponent(f.name)}`, new Response(f, { headers: { "content-type": f.type } }));
    }
    await cache.put("/share-meta", new Response(JSON.stringify({ text, files: names }), { headers: { "content-type": "application/json" } }));
  } catch { /* on ouvre quand même l'app */ }
  return Response.redirect("/?share=1", 303);
}

// Interface : réseau d'abord, cache seulement hors connexion. API : jamais de cache.
self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === "POST" && url.pathname === "/share" && url.origin === self.location.origin) {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  const isShell = req.mode === "navigate" || SHELL_FILES.includes(url.pathname) || url.pathname.startsWith("/static/");
  if (!isShell) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put(req.mode === "navigate" ? "/" : req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req.mode === "navigate" ? "/" : req))
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || "agents-hub";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag,
      icon: "/static/icons/icon-192.png",
      data: { url: data.url || "/", approval: data.approval || null },
      actions: Array.isArray(data.actions) ? data.actions.slice(0, 2) : [],
      renotify: Boolean(data.tag),
    }).then(() => self.clients.matchAll({ type: "window" }))
      .then((clients) => clients.forEach((c) => c.postMessage({ type: "notification" })))
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { approval } = event.notification.data || {};
  if (approval && (event.action === "approve" || event.action === "reject")) {
    // Décision depuis la notification : même session que l'app (cookie Cloudflare Access). Si elle échoue,
    // on ouvre l'app sur la demande pour décider là-bas.
    event.waitUntil(
      fetch(`/approvals/${encodeURIComponent(approval)}`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: event.action }),
      })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("refusé"))))
        .then((out) => self.registration.showNotification(
          out.ok ? (event.action === "approve" ? "Action exécutée" : "Demande refusée") : "Échec de l'action",
          { body: out.ok ? "" : String(out.error || ""), tag: `decision-${approval}`, icon: "/static/icons/icon-192.png" }))
        .catch(() => self.clients.openWindow(`/?approval=${encodeURIComponent(approval)}`))
    );
    return;
  }
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const open = clients.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        open.postMessage({ type: "open", url: target });
        return open.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
