// sw.js — nécessaire uniquement pour intercepter le partage d'image depuis
// une autre appli (galerie, appli de manhwa) via le "Web Share Target".
// Le reste de l'appli fonctionne sans lui (mode hors-ligne basique en bonus).

const CACHE_NAME = "ptfr-mobile-v1";
const CORE_FILES = ["./index.html", "./manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_FILES))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Interception du partage d'image (POST déclenché par le système Android)
  if (event.request.method === "POST" && url.pathname.endsWith("/index.html")) {
    event.respondWith(handleSharedImage(event.request));
    return;
  }

  // Pour le reste, on tente le réseau puis on retombe sur le cache (offline basique)
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

async function handleSharedImage(request) {
  try {
    const formData = await request.formData();
    const imageFile = formData.get("images");
    if (imageFile) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put("/shared-image", new Response(imageFile));
    }
  } catch (err) {
    console.error("Erreur en traitant l'image partagée :", err);
  }
  return Response.redirect("./index.html?shared=1", 303);
}
