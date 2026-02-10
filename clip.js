const titleEl = document.getElementById("title");
const metaEl = document.getElementById("meta");
const promptEl = document.getElementById("prompt");
const responseEl = document.getElementById("response");
const statusEl = document.getElementById("status");
const openChatBtn = document.getElementById("openChatBtn");
const backBtn = document.getElementById("backBtn");
const copyPromptBtn = document.getElementById("copyPromptBtn");
const copyResponseBtn = document.getElementById("copyResponseBtn");
const copyBothBtn = document.getElementById("copyBothBtn");
const clipContent = document.getElementById("clipContent");
const clipActions = document.getElementById("clipActions");

let clip = null;
let folders = [];

function setStatus(message = "", kind = "") {
  statusEl.textContent = message;
  statusEl.classList.remove("ok", "error");
  if (kind) statusEl.classList.add(kind);
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso || "";
  }
}

function storageGet(defaults) {
  return new Promise((resolve) => {
    chrome.storage.local.get(defaults, (res) => resolve(res));
  });
}

function getFolderName(id) {
  const found = folders.find((folder) => folder.id === id);
  return found ? found.name : "Unknown";
}

function getQueryId() {
  const params = new URLSearchParams(window.location.search);
  return params.get("id");
}

function showMissing() {
  setStatus("Clip not found. It may have been deleted.", "error");
  clipContent.classList.add("hidden");
  clipActions.classList.add("hidden");
  openChatBtn.setAttribute("disabled", "disabled");
}

async function loadClip() {
  const id = getQueryId();
  if (!id) {
    showMissing();
    return;
  }

  const { chatvault_clips: storedClips, chatvault_folders: storedFolders } = await storageGet({
    chatvault_clips: [],
    chatvault_folders: [],
  });

  folders = Array.isArray(storedFolders) ? storedFolders : [];
  const clips = Array.isArray(storedClips) ? storedClips : [];
  clip = clips.find((item) => item.id === id) || null;

  if (!clip) {
    showMissing();
    return;
  }

  titleEl.textContent = clip.title || "Clip";
  metaEl.textContent = `${fmtDate(clip.createdAt)} · ${getFolderName(clip.folderId)}`;
  promptEl.textContent = clip.prompt || "";
  responseEl.textContent = clip.response || "";

  if (!clip.url) {
    openChatBtn.setAttribute("disabled", "disabled");
  }
}

function copyText(text, fallbackMessage) {
  if (!text) {
    setStatus(fallbackMessage, "error");
    return;
  }
  navigator.clipboard.writeText(text).then(
    () => setStatus("Copied.", "ok"),
    () => setStatus("Copy failed.", "error")
  );
}

backBtn.addEventListener("click", () => {
  const url = chrome.runtime.getURL("vault.html");
  window.location.href = url;
});

openChatBtn.addEventListener("click", () => {
  if (clip?.url) chrome.tabs.create({ url: clip.url });
});

copyPromptBtn.addEventListener("click", () => {
  copyText(clip?.prompt || "", "No prompt to copy.");
});

copyResponseBtn.addEventListener("click", () => {
  copyText(clip?.response || "", "No response to copy.");
});

copyBothBtn.addEventListener("click", () => {
  const text =
    (clip?.prompt ? `Prompt:\n${clip.prompt}\n\n` : "") +
    `Response:\n${clip?.response || ""}`;
  copyText(text, "Nothing to copy.");
});

loadClip();
