const listEl = document.getElementById("list");
const searchEl = document.getElementById("search");
const folderEl = document.getElementById("folderFilter");
const statusEl = document.getElementById("status");
const openVaultBtn = document.getElementById("openVaultBtn");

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
      : "No clips yet. Use the Save button on a ChatGPT response.";
    listEl.innerHTML = `<div class="empty">${escapeHtml(emptyText)}</div>`;
    return;
  }

  listEl.innerHTML = filtered.map((clip) => `
    <div class="card" data-id="${escapeHtml(clip.id)}">
      <div class="title">${escapeHtml(clip.title || "Untitled")}</div>
      <div class="meta">${escapeHtml(fmtDate(clip.createdAt))} · ${escapeHtml(getFolderName(clip.folderId))}</div>
      <div class="snip">${escapeHtml(getSnippet(clip))}</div>
      <div class="actions">
        <button class="btn primary openBtn">Open</button>
        <button class="btn danger delBtn">Delete</button>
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

listEl.addEventListener("click", async (e) => {
  const card = e.target.closest(".card");
  if (!card) return;
  const id = card.getAttribute("data-id");
  const clip = allClips.find((item) => item.id === id);
  if (!clip) return;

  if (e.target.classList.contains("openBtn")) {
    if (clip.url) chrome.tabs.create({ url: clip.url });
    return;
  }

  if (e.target.classList.contains("delBtn")) {
    const next = allClips.filter((item) => item.id !== id);
    await storageSet({ chatvault_clips: next });
    allClips = next;
    render();
    setStatus("Clip deleted.", "ok");
  }
});

folderEl.addEventListener("change", render);
searchEl.addEventListener("input", render);

openVaultBtn.addEventListener("click", () => {
  const url = chrome.runtime.getURL("vault.html");
  chrome.tabs.create({ url });
});

loadData();
