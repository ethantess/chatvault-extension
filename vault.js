const listEl = document.getElementById("list");
const searchEl = document.getElementById("search");
const folderEl = document.getElementById("folderFilter");
const statusEl = document.getElementById("status");
const newFolderInput = document.getElementById("newFolderName");
const newFolderBtn = document.getElementById("newFolderBtn");

let allClips = [];
let folders = [];
let statusTimer = null;

function setStatus(message = "", kind = "") {
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }

  statusEl.textContent = message;
  statusEl.classList.remove("ok", "error");
  if (kind) statusEl.classList.add(kind);

  if (message) {
    statusTimer = setTimeout(() => {
      statusEl.textContent = "";
      statusEl.classList.remove("ok", "error");
      statusTimer = null;
    }, 3000);
  }
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString();
  } catch {
    return iso || "";
  }
}

function escapeHtml(s) {
  return (s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[c]));
}

function storageGet(defaults) {
  return new Promise((resolve) => {
    chrome.storage.local.get(defaults, (res) => resolve(res));
  });
}

function storageSet(payload) {
  return new Promise((resolve) => {
    chrome.storage.local.set(payload, () => resolve());
  });
}

function createFolder(name) {
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    createdAt: new Date().toISOString(),
  };
}

async function ensureFolders() {
  const { chatvault_folders: stored } = await storageGet({ chatvault_folders: [] });
  let next = Array.isArray(stored) ? stored : [];
  if (!next.length) {
    next = [createFolder("Inbox"), createFolder("Favorites")];
    await storageSet({ chatvault_folders: next });
  }
  return next;
}

function getFolderName(id) {
  const found = folders.find((folder) => folder.id === id);
  return found ? found.name : "Unknown";
}

function getSnippet(clip) {
  const prompt = clip.prompt ? `Prompt:\n${clip.prompt}\n\n` : "";
  const response = `Response:\n${clip.response || ""}`;
  return `${prompt}${response}`;
}

function render() {
  const query = searchEl.value.trim().toLowerCase();
  const folderId = folderEl.value;

  const filtered = allClips.filter((clip) => {
    const matchesFolder = folderId === "all" || clip.folderId === folderId;
    if (!matchesFolder) return false;

    if (!query) return true;

    return (
      (clip.title || "").toLowerCase().includes(query) ||
      (clip.prompt || "").toLowerCase().includes(query) ||
      (clip.response || "").toLowerCase().includes(query)
    );
  });

  if (!filtered.length) {
    const emptyText = allClips.length
      ? "No matches."
      : "No clips yet. Save a response from ChatGPT.";
    listEl.innerHTML = `<div class="empty">${escapeHtml(emptyText)}</div>`;
    return;
  }

  listEl.innerHTML = filtered.map((clip) => `
    <div class="card" data-id="${escapeHtml(clip.id)}">
      <div class="title">${escapeHtml(clip.title || "Untitled")}</div>
      <div class="meta">${escapeHtml(fmtDate(clip.createdAt))} · ${escapeHtml(getFolderName(clip.folderId))}</div>
      <div class="snip">${escapeHtml(getSnippet(clip))}</div>
      <div class="actions">
        <button class="btn primary viewBtn">View</button>
        <button class="btn danger delBtn">Delete</button>
        <button class="btn secondary openChatBtn" ${clip.url ? "" : "disabled"}>Open chat</button>
      </div>
    </div>
  `).join("");
}

async function loadData() {
  folders = await ensureFolders();
  const { chatvault_clips: stored } = await storageGet({ chatvault_clips: [] });
  allClips = Array.isArray(stored) ? stored : [];
  renderFolderFilter();
  render();
}

function renderFolderFilter() {
  const selected = folderEl.value || "all";
  folderEl.innerHTML = "";

  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "All folders";
  folderEl.appendChild(allOption);

  folders.forEach((folder) => {
    const option = document.createElement("option");
    option.value = folder.id;
    option.textContent = folder.name;
    folderEl.appendChild(option);
  });

  folderEl.value = folders.some((folder) => folder.id === selected) ? selected : "all";
}

async function handleCreateFolder() {
  const name = newFolderInput.value.trim();
  if (!name) {
    setStatus("Enter a folder name.", "error");
    return;
  }
  const folder = createFolder(name);
  const next = [...folders, folder];
  await storageSet({ chatvault_folders: next, chatvault_lastFolderId: folder.id });
  folders = next;
  renderFolderFilter();
  folderEl.value = folder.id;
  newFolderInput.value = "";
  render();
  setStatus("Folder created.", "ok");
}

function openClip(clipId) {
  const url = chrome.runtime.getURL(`clip.html?id=${encodeURIComponent(clipId)}`);
  window.location.href = url;
}

listEl.addEventListener("click", async (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  const id = card.getAttribute("data-id");
  const clip = allClips.find((item) => item.id === id);
  if (!clip) return;

  if (e.target.classList.contains("viewBtn")) {
    openClip(id);
    return;
  }

  if (e.target.classList.contains("delBtn")) {
    const next = allClips.filter((item) => item.id !== id);
    await storageSet({ chatvault_clips: next });
    allClips = next;
    render();
    setStatus("Clip deleted.", "ok");
    return;
  }

  if (e.target.classList.contains("openChatBtn")) {
    if (clip.url) chrome.tabs.create({ url: clip.url });
    return;
  }

  if (card.contains(e.target)) {
    openClip(id);
  }
});

folderEl.addEventListener("change", render);
searchEl.addEventListener("input", render);
newFolderBtn.addEventListener("click", handleCreateFolder);
newFolderInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleCreateFolder();
});

loadData();
