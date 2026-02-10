(() => {
  const DEBUG = Boolean(window.localStorage && localStorage.getItem("chatvault_debug"));
  const SCAN_DEBOUNCE_MS = 250;

  const ROLE_SELECTOR = "[data-message-author-role]";
  const ASSISTANT_SELECTOR = "[data-message-author-role=\"assistant\"]";
  const USER_SELECTOR = "[data-message-author-role=\"user\"]";

  const STYLE_ID = "chatvault-style";
  const BOUND_ATTR = "data-chatvault-bound";

  let scanTimer = null;

  function log(...args) {
    if (DEBUG) {
      console.log("[ChatVault]", ...args);
    }
  }

  function normalizeText(text) {
    return (text || "").replace(/\s+$/g, "").trim();
  }

  function findContentNode(root) {
    if (!root) return null;

    return (
      root.querySelector("[data-message-content]") ||
      root.querySelector(".markdown") ||
      root.querySelector(".prose") ||
      root.querySelector(".prose-sm") ||
      root.querySelector(".whitespace-pre-wrap") ||
      root
    );
  }

  function extractText(root) {
    const contentNode = findContentNode(root);
    if (!contentNode) return "";

    return normalizeText(contentNode.innerText || contentNode.textContent || "");
  }

  function makeTitle(prompt, response) {
    const base = normalizeText(prompt) || normalizeText(response) || "Untitled";
    const max = 80;
    if (base.length <= max) return base;
    return `${base.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .chatvault-message{position:relative;}
      .chatvault-hover:hover{outline:1px solid rgba(79,156,255,.35);outline-offset:2px;border-radius:12px;}
      .chatvault-save-btn{
        position:absolute;top:8px;left:8px;z-index:30;
        font-size:12px;line-height:1;
        padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.15);
        background:rgba(15,15,18,.88);color:#f2f3f5;cursor:pointer;
        opacity:0;pointer-events:none;transition:opacity .12s ease-in-out;
      }
      .chatvault-message:hover .chatvault-save-btn{opacity:1;pointer-events:auto;}
      .chatvault-popover{
        position:absolute;top:32px;left:8px;z-index:40;
        min-width:210px;background:#0f0f12;color:#f2f3f5;
        border:1px solid rgba(255,255,255,.12);border-radius:10px;
        padding:8px;box-shadow:0 10px 28px rgba(0,0,0,.3);
        display:none;
      }
      .chatvault-popover.open{display:block;}
      .chatvault-row{display:flex;gap:6px;align-items:center;margin-bottom:6px;}
      .chatvault-label{font-size:11px;color:rgba(255,255,255,.6);}
      .chatvault-select,.chatvault-input{
        width:100%;padding:6px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.12);
        background:#141417;color:#f2f3f5;font-size:12px;outline:none;
      }
      .chatvault-actions{display:flex;gap:6px;justify-content:flex-end;margin-top:8px;}
      .chatvault-btn{
        padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.12);
        background:rgba(255,255,255,.08);color:#f2f3f5;font-size:12px;cursor:pointer;
      }
      .chatvault-btn.primary{border-color:rgba(79,156,255,.4);background:rgba(79,156,255,.2);}
      .chatvault-status{margin-top:6px;font-size:11px;color:rgba(255,255,255,.6);}
      .chatvault-hidden{display:none;}
    `;
    document.head.appendChild(style);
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
    let folders = Array.isArray(stored) ? stored : [];
    if (folders.length === 0) {
      folders = [createFolder("Inbox"), createFolder("Favorites")];
      await storageSet({ chatvault_folders: folders });
    }
    return folders;
  }

  function findInboxId(folders) {
    const inbox = folders.find((folder) => folder.name.toLowerCase() === "inbox");
    return inbox ? inbox.id : folders[0]?.id || "";
  }

  async function getLastFolderId(folders) {
    const { chatvault_lastFolderId } = await storageGet({ chatvault_lastFolderId: "" });
    const valid = folders.some((folder) => folder.id === chatvault_lastFolderId);
    return valid ? chatvault_lastFolderId : findInboxId(folders);
  }

  async function saveClip({ prompt, response, folderId }) {
    const { chatvault_clips: stored } = await storageGet({ chatvault_clips: [] });
    const clips = Array.isArray(stored) ? stored : [];

    const clip = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      url: window.location.href,
      title: makeTitle(prompt, response),
      prompt,
      response,
      folderId,
    };

    const next = [clip, ...clips];
    await storageSet({
      chatvault_clips: next,
      chatvault_lastFolderId: folderId,
    });

    return clip;
  }

  function findPreviousUserNode(assistantNode) {
    const nodes = Array.from(document.querySelectorAll(ROLE_SELECTOR));
    const index = nodes.indexOf(assistantNode);
    if (index <= 0) return null;

    for (let i = index - 1; i >= 0; i -= 1) {
      if (nodes[i].matches(USER_SELECTOR)) return nodes[i];
    }

    return null;
  }

  function closeAllPopovers() {
    document.querySelectorAll(".chatvault-popover.open").forEach((popover) => {
      popover.classList.remove("open");
    });
  }

  async function populateFolderSelect(selectEl) {
    const folders = await ensureFolders();
    const lastFolderId = await getLastFolderId(folders);

    selectEl.innerHTML = "";
    folders.forEach((folder) => {
      const option = document.createElement("option");
      option.value = folder.id;
      option.textContent = folder.name;
      if (folder.id === lastFolderId) option.selected = true;
      selectEl.appendChild(option);
    });

    const newOption = document.createElement("option");
    newOption.value = "__new__";
    newOption.textContent = "+ New folder";
    selectEl.appendChild(newOption);

    return { folders, selectedId: lastFolderId };
  }

  function buildPopover(container) {
    const popover = document.createElement("div");
    popover.className = "chatvault-popover";

    const row = document.createElement("div");
    row.className = "chatvault-row";

    const label = document.createElement("div");
    label.className = "chatvault-label";
    label.textContent = "Folder";

    const select = document.createElement("select");
    select.className = "chatvault-select";

    row.appendChild(label);
    row.appendChild(select);

    const newRow = document.createElement("div");
    newRow.className = "chatvault-row chatvault-hidden";

    const newInput = document.createElement("input");
    newInput.className = "chatvault-input";
    newInput.placeholder = "New folder name";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "chatvault-btn";
    addBtn.textContent = "Add";

    newRow.appendChild(newInput);
    newRow.appendChild(addBtn);

    const actions = document.createElement("div");
    actions.className = "chatvault-actions";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "chatvault-btn primary";
    saveBtn.textContent = "Save";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "chatvault-btn";
    cancelBtn.textContent = "Cancel";

    actions.appendChild(cancelBtn);
    actions.appendChild(saveBtn);

    const status = document.createElement("div");
    status.className = "chatvault-status";

    popover.appendChild(row);
    popover.appendChild(newRow);
    popover.appendChild(actions);
    popover.appendChild(status);

    const toggleNewRow = () => {
      const isNew = select.value === "__new__";
      if (isNew) {
        newRow.classList.remove("chatvault-hidden");
        newInput.focus();
      } else {
        newRow.classList.add("chatvault-hidden");
        status.textContent = "";
      }
    };

    select.addEventListener("change", toggleNewRow);

    addBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const name = newInput.value.trim();
      if (!name) {
        status.textContent = "Enter a folder name.";
        return;
      }
      const folders = await ensureFolders();
      const folder = createFolder(name);
      const next = [...folders, folder];
      await storageSet({ chatvault_folders: next, chatvault_lastFolderId: folder.id });
      await populateFolderSelect(select);
      select.value = folder.id;
      newInput.value = "";
      newRow.classList.add("chatvault-hidden");
      status.textContent = "Folder added.";
    });

    cancelBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      popover.classList.remove("open");
    });

    saveBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      status.textContent = "";

      let folderId = select.value;
      if (folderId === "__new__") {
        const name = newInput.value.trim();
        if (!name) {
          status.textContent = "Enter a folder name.";
          return;
        }
        const folders = await ensureFolders();
        const folder = createFolder(name);
        const next = [...folders, folder];
        await storageSet({ chatvault_folders: next, chatvault_lastFolderId: folder.id });
        folderId = folder.id;
      }

      const response = extractText(container);
      if (!response) {
        status.textContent = "Unable to read response.";
        return;
      }

      const userNode = findPreviousUserNode(container);
      const prompt = userNode ? extractText(userNode) : "";

      await saveClip({ prompt, response, folderId });
      status.textContent = "Saved.";
      window.setTimeout(() => popover.classList.remove("open"), 600);
    });

    popover.addEventListener("click", (e) => e.stopPropagation());

    container.appendChild(popover);

    return { popover, select, newRow, newInput, status };
  }

  function attachSaveUi(container) {
    if (container.getAttribute(BOUND_ATTR) === "1") return;
    container.setAttribute(BOUND_ATTR, "1");
    container.classList.add("chatvault-message", "chatvault-hover");

    const button = document.createElement("button");
    button.type = "button";
    button.className = "chatvault-save-btn";
    button.textContent = "Save";

    container.appendChild(button);

    let popoverEl = null;
    let selectEl = null;
    let newRowEl = null;
    let newInputEl = null;
    let statusEl = null;

    button.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!popoverEl) {
        const built = buildPopover(container);
        popoverEl = built.popover;
        selectEl = built.select;
        newRowEl = built.newRow;
        newInputEl = built.newInput;
        statusEl = built.status;
      }

      closeAllPopovers();
      await populateFolderSelect(selectEl);
      newRowEl.classList.add("chatvault-hidden");
      newInputEl.value = "";
      statusEl.textContent = "";
      popoverEl.classList.add("open");
    });
  }

  function scanAssistantMessages() {
    ensureStyles();

    const assistants = Array.from(document.querySelectorAll(ASSISTANT_SELECTOR));
    if (!assistants.length) return;

    assistants.forEach((node) => attachSaveUi(node));
  }

  function scheduleScan() {
    if (scanTimer) return;

    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scanAssistantMessages();
    }, SCAN_DEBOUNCE_MS);
  }

  function startObserver() {
    if (!document.body) return;

    document.addEventListener("click", (e) => {
      if (e.target.closest(".chatvault-popover") || e.target.closest(".chatvault-save-btn")) {
        return;
      }
      closeAllPopovers();
    });

    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    scheduleScan();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }

  log("ChatVault content script loaded");
})();
