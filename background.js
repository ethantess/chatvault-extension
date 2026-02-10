const STORAGE_LATEST_KEY = "chatvault_latest";
const STORAGE_CLIPS_KEY = "chatvault_clips";

function normalizeTitle(text) {
  return (text || "").replace(/\s+/g, " ").trim();
}

function makeTitle(prompt, response) {
  const base = normalizeTitle(prompt) || normalizeTitle(response) || "Untitled";
  const max = 80;
  if (base.length <= max) return base;
  return `${base.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
}

function getFromStorage(key, fallback) {
  return new Promise((resolve) => {
    chrome.storage.local.get({ [key]: fallback }, (res) => {
      resolve(res[key]);
    });
  });
}

function setInStorage(payload) {
  return new Promise((resolve) => {
    chrome.storage.local.set(payload, () => resolve());
  });
}

async function storeLatest(msg, sender) {
  if (!msg?.user || !msg?.assistant) return;

  const latest = {
    user: msg.user,
    assistant: msg.assistant,
    url: msg.url || sender?.tab?.url || "",
    timestamp: msg.timestamp || Date.now(),
  };

  await setInStorage({ [STORAGE_LATEST_KEY]: latest });
}

async function getLatest() {
  const latest = await getFromStorage(STORAGE_LATEST_KEY, null);
  return latest;
}

async function getClips() {
  const clips = await getFromStorage(STORAGE_CLIPS_KEY, []);
  return Array.isArray(clips) ? clips : [];
}

async function saveLatestClip() {
  const latest = await getLatest();
  if (!latest?.user || !latest?.assistant) {
    return { ok: false, error: "No latest prompt/response detected yet." };
  }

  const clip = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    url: latest.url || "",
    title: makeTitle(latest.user, latest.assistant),
    prompt: latest.user,
    response: latest.assistant,
  };

  const clips = await getClips();
  const next = [clip, ...clips];
  await setInStorage({ [STORAGE_CLIPS_KEY]: next });
  return { ok: true, clip };
}

async function deleteClip(id) {
  if (!id) return { ok: false, error: "Missing clip id." };
  const clips = await getClips();
  const next = clips.filter((clip) => clip.id !== id);
  await setInStorage({ [STORAGE_CLIPS_KEY]: next });
  return { ok: true, count: next.length };
}

async function clearClips() {
  await setInStorage({ [STORAGE_CLIPS_KEY]: [] });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg?.type) return;

  if (msg.type === "chatvault-latest") {
    storeLatest(msg, sender);
    return;
  }

  if (msg.type === "chatvault-get-latest") {
    getLatest().then((latest) => sendResponse({ ok: true, latest }));
    return true;
  }

  if (msg.type === "chatvault-save-latest") {
    saveLatestClip().then((result) => sendResponse(result));
    return true;
  }

  if (msg.type === "chatvault-list") {
    getClips().then((clips) => sendResponse({ ok: true, clips }));
    return true;
  }

  if (msg.type === "chatvault-delete") {
    deleteClip(msg.id).then((result) => sendResponse(result));
    return true;
  }

  if (msg.type === "chatvault-clear") {
    clearClips().then((result) => sendResponse(result));
    return true;
  }
});
