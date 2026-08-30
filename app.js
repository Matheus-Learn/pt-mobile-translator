// app.js — logique de la mini-appli mobile (aucune dépendance externe).
// Tout est stocké en local (localStorage) : rien ne quitte le téléphone
// à part les appels à l'API Gemini nécessaires à la traduction.

const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_DECK = "Português A1 - Manhwa";

const els = {
  settingsBtn: document.getElementById("settingsBtn"),
  settingsDialog: document.getElementById("settingsDialog"),
  apiKeyInput: document.getElementById("apiKeyInput"),
  modelInput: document.getElementById("modelInput"),
  deckInput: document.getElementById("deckInput"),
  saveSettingsBtn: document.getElementById("saveSettingsBtn"),
  closeSettingsBtn: document.getElementById("closeSettingsBtn"),

  textInput: document.getElementById("textInput"),
  translateTextBtn: document.getElementById("translateTextBtn"),
  pickImageBtn: document.getElementById("pickImageBtn"),
  imageInput: document.getElementById("imageInput"),
  imagePreview: document.getElementById("imagePreview"),
  translateStatus: document.getElementById("translateStatus"),

  resultCard: document.getElementById("resultCard"),
  resOriginal: document.getElementById("resOriginal"),
  resTranslation: document.getElementById("resTranslation"),
  resNote: document.getElementById("resNote"),
  addFullBtn: document.getElementById("addFullBtn"),
  wordsList: document.getElementById("wordsList"),

  pendingCount: document.getElementById("pendingCount"),
  pendingList: document.getElementById("pendingList"),
  exportBtn: document.getElementById("exportBtn"),
  clearBtn: document.getElementById("clearBtn"),
  exportStatus: document.getElementById("exportStatus"),
};

let currentResult = null; // dernier résultat de traduction affiché

// ---------- Réglages ----------

function loadSettings() {
  return {
    apiKey: localStorage.getItem("apiKey") || "",
    model: localStorage.getItem("model") || DEFAULT_MODEL,
    deck: localStorage.getItem("deck") || DEFAULT_DECK,
  };
}

els.settingsBtn.addEventListener("click", () => {
  const s = loadSettings();
  els.apiKeyInput.value = s.apiKey;
  els.modelInput.value = s.model;
  els.deckInput.value = s.deck;
  els.settingsDialog.showModal();
  if (!s.apiKey) {
    // Première utilisation : on force l'ouverture des réglages
  }
});

els.closeSettingsBtn.addEventListener("click", () => els.settingsDialog.close());

els.saveSettingsBtn.addEventListener("click", () => {
  localStorage.setItem("apiKey", els.apiKeyInput.value.trim());
  localStorage.setItem("model", els.modelInput.value.trim() || DEFAULT_MODEL);
  localStorage.setItem("deck", els.deckInput.value.trim() || DEFAULT_DECK);
  els.settingsDialog.close();
});

// Ouvre les réglages automatiquement si aucune clé n'est configurée
window.addEventListener("load", () => {
  if (!loadSettings().apiKey) {
    els.settingsBtn.click();
  }
  handleIncomingShare();
  registerServiceWorker();
});

async function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("sw.js");
    } catch (err) {
      console.warn("Service worker non enregistré (l'appli marche quand même) :", err);
    }
  }
}

// ---------- Réception d'une image partagée depuis une autre appli ----------

async function handleIncomingShare() {
  const params = new URLSearchParams(location.search);
  if (params.get("shared") !== "1") return;

  els.translateStatus.innerHTML = `<span class="loading">Récupération de l'image partagée…</span>`;
  try {
    const cache = await caches.open("ptfr-mobile-v1");
    const response = await cache.match("/shared-image");
    if (!response) {
      els.translateStatus.textContent = "Aucune image partagée trouvée.";
      return;
    }
    const blob = await response.blob();
    await cache.delete("/shared-image");
    showImagePreview(blob);
    els.translateStatus.textContent = "";
    translateImage(blob);
  } catch (err) {
    els.translateStatus.textContent = "✘ Erreur en récupérant l'image partagée : " + err.message;
    els.translateStatus.className = "status error";
  }
}

// ---------- Sélection manuelle d'image ----------

els.pickImageBtn.addEventListener("click", () => els.imageInput.click());

els.imageInput.addEventListener("change", () => {
  const file = els.imageInput.files[0];
  if (!file) return;
  showImagePreview(file);
  translateImage(file);
});

function showImagePreview(blobOrFile) {
  els.imagePreview.src = URL.createObjectURL(blobOrFile);
  els.imagePreview.style.display = "block";
}

// ---------- Traduction texte ----------

els.translateTextBtn.addEventListener("click", () => {
  const texte = els.textInput.value.trim();
  if (!texte) return;
  translateText(texte);
});

function buildPrompt() {
  return `Tu es un assistant qui aide un francophone apprenant le portugais brésilien (niveau A1-A2) à comprendre un texte tiré d'un manhwa/manga.
Donne :
1. Le texte exact tel qu'il apparaît (corrige seulement les fautes de frappe évidentes).
2. Une traduction française naturelle et fluide.
3. Une courte note grammaticale ou culturelle si utile (sinon chaîne vide).
4. Une liste de 2 à 6 mots ou verbes clés à mémoriser.

Réponds UNIQUEMENT avec un JSON strict, sans markdown :
{
  "texte_original": "...",
  "traduction": "...",
  "note": "...",
  "mots_cles": [
    {"mot": "forme telle qu'elle apparaît", "base": "forme de base/infinitif si verbe sinon identique", "traduction": "traduction courte", "type": "verbo ou autre"}
  ]
}`;
}

async function translateText(texte) {
  const { apiKey, model } = loadSettings();
  if (!apiKey) {
    els.translateStatus.textContent = "Configure d'abord ta clé API (⚙️ en haut à droite).";
    els.translateStatus.className = "status error";
    return;
  }
  setLoading(true, "Traduction en cours…");

  try {
    const prompt = buildPrompt() + `\n\nTexte à traiter :\n"""${texte}"""`;
    const parsed = await callGeminiText(prompt, apiKey, model);
    showResult(parsed);
  } catch (err) {
    els.translateStatus.textContent = "✘ " + err.message;
    els.translateStatus.className = "status error";
  } finally {
    setLoading(false);
  }
}

async function translateImage(fileOrBlob) {
  const { apiKey, model } = loadSettings();
  if (!apiKey) {
    els.translateStatus.textContent = "Configure d'abord ta clé API (⚙️ en haut à droite).";
    els.translateStatus.className = "status error";
    return;
  }
  setLoading(true, "Lecture de l'image et traduction…");

  try {
    const base64 = await blobToBase64(fileOrBlob);
    const mimeType = fileOrBlob.type || "image/png";
    const prompt =
      buildPrompt() +
      `\n\nLe texte à traiter se trouve dans l'image fournie (probablement une bulle de dialogue). Repère le texte portugais le plus visible/important de l'image.`;
    const parsed = await callGeminiVision(prompt, base64, mimeType, apiKey, model);
    showResult(parsed);
  } catch (err) {
    els.translateStatus.textContent = "✘ " + err.message;
    els.translateStatus.className = "status error";
  } finally {
    setLoading(false);
  }
}

function setLoading(isLoading, message) {
  els.translateTextBtn.disabled = isLoading;
  els.pickImageBtn.disabled = isLoading;
  els.translateStatus.className = "status";
  els.translateStatus.innerHTML = isLoading ? `<span class="loading">${message}</span>` : "";
}

// ---------- Appels Gemini (directement depuis le navigateur) ----------

async function callGeminiText(prompt, apiKey, model) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3 },
      }),
    }
  );
  return parseGeminiJsonResponse(res);
}

async function callGeminiVision(prompt, base64Data, mimeType, apiKey, model) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64Data } },
            ],
          },
        ],
        generationConfig: { temperature: 0.3 },
      }),
    }
  );
  return parseGeminiJsonResponse(res);
}

async function parseGeminiJsonResponse(res) {
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Erreur API Gemini (${res.status}) : ${errText.slice(0, 200)}`);
  }
  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") || "";
  const cleaned = rawText.replace(/```json|```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch (err) {
    throw new Error("Réponse inattendue du modèle (JSON invalide).");
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// ---------- Affichage du résultat ----------

function showResult(result) {
  currentResult = result;
  els.resultCard.style.display = "block";
  els.resOriginal.textContent = result.texte_original || "";
  els.resTranslation.textContent = result.traduction || "";
  els.resNote.textContent = result.note || "";

  els.addFullBtn.onclick = () => {
    addToPending({
      front: result.texte_original,
      back: result.traduction,
      contexte: result.note || "",
      tags: "phrase",
    });
    flashAdded(els.addFullBtn);
  };

  const mots = result.mots_cles || [];
  els.wordsList.innerHTML = mots
    .map(
      (m, i) => `
      <div class="word-row">
        <span class="word-mot">${escapeHtml(m.mot)}</span>
        <span class="word-trad">${escapeHtml(m.traduction)}</span>
        <button class="word-add" data-idx="${i}">＋ Ajouter</button>
      </div>`
    )
    .join("");

  els.wordsList.querySelectorAll(".word-add").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = mots[parseInt(btn.dataset.idx, 10)];
      addToPending({
        front: m.base || m.mot,
        back: m.traduction,
        contexte: `${result.texte_original} — ${result.traduction}`,
        tags: m.type === "verbo" ? "verbe" : "mot",
      });
      flashAdded(btn);
    });
  });

  els.resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
}

function flashAdded(btn) {
  btn.textContent = "✔ Ajouté";
  btn.classList.add("added");
  setTimeout(() => {
    btn.textContent = "＋ Ajouter";
    btn.classList.remove("added");
  }, 1200);
}

// ---------- Liste en attente (localStorage) ----------

function getPending() {
  try {
    return JSON.parse(localStorage.getItem("pendingCards") || "[]");
  } catch {
    return [];
  }
}

function setPending(list) {
  localStorage.setItem("pendingCards", JSON.stringify(list));
  renderPending();
}

function addToPending(item) {
  const list = getPending();
  list.push(item);
  setPending(list);
}

function removePending(index) {
  const list = getPending();
  list.splice(index, 1);
  setPending(list);
}

function renderPending() {
  const list = getPending();
  els.pendingCount.textContent = list.length;
  els.pendingList.innerHTML = list
    .map(
      (item, i) => `
      <div class="pending-item">
        <span class="pending-front">${escapeHtml(item.front)}</span>
        <span class="pending-back">${escapeHtml(item.back)}</span>
        <span class="pending-del" data-idx="${i}">×</span>
      </div>`
    )
    .join("");

  els.pendingList.querySelectorAll(".pending-del").forEach((del) => {
    del.addEventListener("click", () => removePending(parseInt(del.dataset.idx, 10)));
  });
}

els.clearBtn.addEventListener("click", () => {
  if (confirm("Vider toute la liste en attente ? (fais bien l'export avant si besoin)")) {
    setPending([]);
    els.exportStatus.textContent = "";
  }
});

// ---------- Export pour import Anki ----------

els.exportBtn.addEventListener("click", () => {
  const list = getPending();
  if (!list.length) {
    els.exportStatus.textContent = "La liste est vide.";
    els.exportStatus.className = "status error";
    return;
  }

  const { deck } = loadSettings();
  const header = [
    "#separator:tab",
    "#html:false",
    `#deck:${deck}`,
    "#tags column:4",
  ].join("\n");

  const rows = list
    .map((item) =>
      [item.front, item.back, item.contexte || "", item.tags || ""]
        .map((v) => (v || "").replace(/\t/g, " ").replace(/\n/g, " "))
        .join("\t")
    )
    .join("\n");

  const content = header + "\n" + rows + "\n";
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const dateStr = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `ptfr-a-importer-${dateStr}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  els.exportStatus.textContent = `✔ Fichier téléchargé (${list.length} carte(s)). Tu peux maintenant vider la liste si l'import a réussi.`;
  els.exportStatus.className = "status ok";
});

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = String(str ?? "");
  return div.innerHTML;
}

// Premier rendu
renderPending();
