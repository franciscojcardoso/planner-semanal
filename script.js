(() => {
  const STORAGE_KEY = "planner-semanal-v2";
  const GH_CONFIG_KEY = "planner-semanal-gh-config";
  const API_URL = "/api/planner";

  const LIST_IDS = [
    "backlog",
    "segunda",
    "terca",
    "quarta",
    "quinta",
    "sexta",
    "sabado",
    "domingo",
    "importante",
    "prioridades-1",
    "prioridades-2",
    "concluidas",
  ];

  const LIST_LABELS = {
    backlog: "Backlog",
    segunda: "Segunda",
    terca: "Terça",
    quarta: "Quarta",
    quinta: "Quinta",
    sexta: "Sexta",
    sabado: "Sábado",
    domingo: "Domingo",
    importante: "Importante",
    "prioridades-1": "Prioridades (Esq.)",
    "prioridades-2": "Prioridades (Dir.)",
    concluidas: "Concluídas",
  };

  const DAY_IDS = ["segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo"];

  const INITIAL_TASKS_SEED = {
    backlog: [
      { id: "init-1", text: "Encomendar o bolo e os salgados p/ o aniversário da mãe", done: false },
      { id: "init-2", text: "Pagar o apto via Caixa", done: false },
      { id: "init-3", text: "Falar com o suporte Connect Já sobre o boleto", done: false },
      { id: "init-4", text: "Vaga da Atlântico", done: false },
      { id: "init-5", text: "Comprar o tapete higiênico", done: false },
      { id: "init-6", text: "Falar com a Camila sobre o encontro presencial", done: false },
      { id: "init-7", text: "Ver meus exames no Hapvida", done: false },
      { id: "init-8", text: "Artigo Thaís", done: false },
      { id: "init-9", text: "Avisar a Jamile sobre a academia", done: false },
      { id: "init-10", text: "Medir a glicemia", done: false },
      { id: "init-11", text: "Colocar os alarmes novamente - medicações", done: false },
    ],
    quarta: [
      { id: "init-12", text: "Acompanhar a Juciane na consulta na quarta", done: false },
    ],
  };

  const workspaceEl = document.querySelector(".workspace");
  const monthYearInput = document.getElementById("month-year");
  const btnFillWeek = document.getElementById("btn-fill-week");
  const btnClearAll = document.getElementById("btn-clear-all");
  const btnPrint = document.getElementById("btn-print");
  const btnExportJson = document.getElementById("btn-export-json");
  const btnImportJson = document.getElementById("btn-import-json");
  const importJsonInput = document.getElementById("import-json-input");
  const clearDialog = document.getElementById("clear-dialog");
  const saveStatusEl = document.getElementById("save-status");
  const backlogCountEl = document.getElementById("backlog-count");
  const completedCountEl = document.getElementById("completed-count");

  // Modal Mover para...
  const moveDialog = document.getElementById("move-dialog");
  const moveTaskPreview = document.getElementById("move-task-preview");
  const moveOptionsEl = document.getElementById("move-options");
  const btnCloseMove = document.getElementById("btn-close-move");

  // Modal GitHub Sync
  const btnSyncConfig = document.getElementById("btn-sync-config");
  const syncDialog = document.getElementById("sync-dialog");
  const ghRepoInput = document.getElementById("gh-repo");
  const ghBranchInput = document.getElementById("gh-branch");
  const ghPathInput = document.getElementById("gh-path");
  const ghTokenInput = document.getElementById("gh-token");
  const btnGhSave = document.getElementById("btn-gh-save");
  const btnGhPull = document.getElementById("btn-gh-pull");

  let state = createEmptyState();
  let serverAvailable = false;
  let ghSha = null;
  let saveTimer = null;
  let ghSaveTimer = null;
  let draggedItemId = null;
  let draggedFromList = null;
  const userToggledDays = new Set();

  function createEmptyState() {
    const lists = {};
    for (const id of LIST_IDS) {
      lists[id] = [];
    }
    const dayNumbers = {};
    for (const day of DAY_IDS) {
      dayNumbers[day] = "";
    }
    return {
      monthYear: "",
      dayNumbers,
      lists,
    };
  }

  function createSeededState() {
    const base = createEmptyState();
    for (const [listId, items] of Object.entries(INITIAL_TASKS_SEED)) {
      base.lists[listId] = items.map((item) => ({ ...item }));
    }
    return base;
  }

  function normalizeState(parsed) {
    const base = createEmptyState();
    if (!parsed || typeof parsed !== "object") return base;

    base.monthYear = typeof parsed.monthYear === "string" ? parsed.monthYear : "";
    if (parsed.dayNumbers && typeof parsed.dayNumbers === "object") {
      for (const day of DAY_IDS) {
        if (typeof parsed.dayNumbers[day] === "string") {
          base.dayNumbers[day] = parsed.dayNumbers[day];
        }
      }
    }
    if (parsed.lists && typeof parsed.lists === "object") {
      for (const id of LIST_IDS) {
        if (Array.isArray(parsed.lists[id])) {
          base.lists[id] = parsed.lists[id].map((item) => ({
            id: String(item.id || generateId()),
            text: typeof item.text === "string" ? item.text : "",
            done: id === "concluidas" ? true : Boolean(item.done),
            completedAt: typeof item.completedAt === "string" ? item.completedAt : null,
            originList: typeof item.originList === "string" ? item.originList : null,
          }));
        }
      }
    }
    return base;
  }

  function setStatus(text, type = "") {
    if (!saveStatusEl) return;
    saveStatusEl.textContent = text;
    saveStatusEl.className = `save-status${type ? ` ${type}` : ""}`;
  }

  // ===== Helpers UTF-8 Base64 para GitHub API =====
  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function getGhConfig() {
    try {
      const raw = localStorage.getItem(GH_CONFIG_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      if (cfg && cfg.repo && cfg.token) {
        return {
          repo: cfg.repo.trim(),
          branch: (cfg.branch || "main").trim(),
          path: (cfg.path || "planner-data.json").trim(),
          token: cfg.token.trim(),
        };
      }
    } catch {
      // ignore
    }
    return null;
  }

  function saveGhConfig(cfg) {
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(cfg));
  }

  async function pullFromGitHub(cfg) {
    const url = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch)}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    });
    if (!res.ok) {
      throw new Error(`GitHub HTTP ${res.status}`);
    }
    const payload = await res.json();
    ghSha = payload.sha || null;
    const decoded = base64ToUtf8(payload.content || "");
    return normalizeState(JSON.parse(decoded));
  }

  async function pushToGitHub(cfg) {
    const url = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}`;
    const body = {
      message: `sync: planner ${new Date().toLocaleString("pt-BR")}`,
      content: utf8ToBase64(JSON.stringify(state, null, 2) + "\n"),
      branch: cfg.branch,
    };
    if (ghSha) {
      body.sha = ghSha;
    }

    const res = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (res.status === 409) {
      setStatus("Conflito no GitHub — clique em GitHub Sync > Puxar", "local");
      return;
    }

    if (!res.ok) {
      throw new Error(`GitHub HTTP ${res.status}`);
    }

    const data = await res.json();
    if (data && data.content && data.content.sha) {
      ghSha = data.content.sha;
    }
    setStatus("Sincronizado", "synced");
  }

  function loadFromLocalStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return normalizeState(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  function saveToLocalStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  async function initData() {
    // 1. Se GitHub Sync estiver configurado, puxa direto do GitHub
    const ghCfg = getGhConfig();
    if (ghCfg) {
      setStatus("Sincronizando...", "");
      try {
        state = await pullFromGitHub(ghCfg);
        saveToLocalStorage();
        setStatus("Sincronizado", "synced");
        renderAll();
        return;
      } catch {
        // Fallback para cache local abaixo
      }
    }

    // 2. Tenta servidor local (server.js)
    if (location.protocol !== "file:") {
      try {
        const res = await fetch(API_URL, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          state = normalizeState(data);
          serverAvailable = true;
          saveToLocalStorage();
          setStatus("Sincronizado", "synced");
          renderAll();
          return;
        }
      } catch {
        // Sem server.js
      }
    }

    // 3. Cache local no navegador
    const cached = loadFromLocalStorage();
    if (cached) {
      state = cached;
      setStatus("Salvo", "synced");
      renderAll();
      return;
    }

    // 4. Primeira visita no GitHub Pages: carrega ./planner-data.json estático
    if (location.protocol !== "file:") {
      try {
        const res = await fetch("./planner-data.json", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          state = normalizeState(data);
          saveToLocalStorage();
          setStatus("Salvo", "synced");
          renderAll();
          return;
        }
      } catch {
        // Fallback para seed embutido
      }
    }

    state = createSeededState();
    saveToLocalStorage();
    setStatus("Salvo", "synced");
    renderAll();
  }

  function saveState() {
    saveToLocalStorage();

    if (serverAvailable) {
      setStatus("Salvando...", "");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        try {
          const res = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(state),
          });
          setStatus(res.ok ? "Sincronizado" : "Salvo", "synced");
        } catch {
          setStatus("Salvo", "synced");
        }
      }, 220);
    } else {
      setStatus("Salvo", "synced");
    }

    const ghCfg = getGhConfig();
    if (ghCfg) {
      setStatus("Sincronizando...", "");
      clearTimeout(ghSaveTimer);
      ghSaveTimer = setTimeout(async () => {
        try {
          await pushToGitHub(ghCfg);
        } catch {
          setStatus("Salvo localmente", "local");
        }
      }, 1200);
    }
  }

  function generateId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function formatDateTime(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function updateSideCounts() {
    if (backlogCountEl) {
      backlogCountEl.textContent = String(state.lists.backlog.length);
    }
    if (completedCountEl) {
      completedCountEl.textContent = String(state.lists.concluidas.length);
    }
  }

  function renderAll() {
    monthYearInput.value = state.monthYear;

    document.querySelectorAll(".day-number").forEach((input) => {
      const day = input.dataset.day;
      input.value = state.dayNumbers[day] || "";
    });

    for (const listId of LIST_IDS) {
      renderList(listId);
    }
    updateSideCounts();
  }

  function syncMobileAccordion(dayId) {
    if (!DAY_IDS.includes(dayId)) return;
    const col = document.querySelector(`.day-column[data-zone="${dayId}"]`);
    if (!col) return;
    const hasTasks = state.lists[dayId].length > 0;
    if (hasTasks) {
      col.classList.remove("mobile-collapsed");
    } else if (!userToggledDays.has(dayId)) {
      col.classList.add("mobile-collapsed");
    }
  }

  function updateDayCount(dayId) {
    if (!DAY_IDS.includes(dayId)) return;
    const badge = document.querySelector(`.day-count[data-count="${dayId}"]`);
    if (!badge) return;
    const count = state.lists[dayId].length;
    badge.textContent = String(count);
    badge.classList.toggle("is-empty", count === 0);
  }

  function renderList(listId) {
    const container = document.querySelector(`.task-list[data-list="${listId}"]`);
    if (!container) return;

    container.innerHTML = "";
    for (const item of state.lists[listId]) {
      container.appendChild(createTaskElement(item, listId));
    }
    if (listId === "backlog" || listId === "concluidas") {
      updateSideCounts();
    }
    updateDayCount(listId);
    syncMobileAccordion(listId);
  }

  function openMoveDialog(item, fromList) {
    moveTaskPreview.textContent = item.text || "(Tarefa sem título)";
    moveOptionsEl.innerHTML = "";

    for (const listId of LIST_IDS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `move-option-btn${listId === fromList ? " current" : ""}`;
      btn.textContent = LIST_LABELS[listId] || listId;
      btn.addEventListener("click", () => {
        if (listId !== fromList) {
          moveTask(fromList, item.id, listId, null, true);
        }
        moveDialog.close();
      });
      moveOptionsEl.appendChild(btn);
    }

    if (typeof moveDialog.showModal === "function") {
      moveDialog.showModal();
    }
  }

  function createTaskElement(item, listId) {
    const row = document.createElement("div");
    row.className = `task-item${item.done ? " completed" : ""}`;
    row.draggable = true;
    row.dataset.id = item.id;
    row.dataset.list = listId;

    const handle = document.createElement("span");
    handle.className = "drag-handle";
    handle.title = "Arrastar para mover";
    handle.textContent = "⋮⋮";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "task-checkbox";
    checkbox.checked = item.done;
    checkbox.setAttribute("aria-label", "Marcar tarefa como concluída");
    checkbox.addEventListener("change", () => {
      const currentList = row.dataset.list;
      if (checkbox.checked) {
        item.done = true;
        item.completedAt = new Date().toISOString();
        if (currentList !== "concluidas") {
          item.originList = currentList;
          const idx = state.lists[currentList].findIndex((t) => t.id === item.id);
          if (idx !== -1) {
            state.lists[currentList].splice(idx, 1);
            state.lists.concluidas.unshift(item);
          }
          saveState();
          renderList(currentList);
          renderList("concluidas");
          return;
        }
      } else {
        item.done = false;
        item.completedAt = null;
        if (currentList === "concluidas") {
          const destList =
            item.originList && LIST_IDS.includes(item.originList) && item.originList !== "concluidas"
              ? item.originList
              : "backlog";
          const idx = state.lists.concluidas.findIndex((t) => t.id === item.id);
          if (idx !== -1) {
            state.lists.concluidas.splice(idx, 1);
            state.lists[destList].push(item);
          }
          saveState();
          renderList("concluidas");
          renderList(destList);
          return;
        }
      }
      row.classList.toggle("completed", item.done);
      saveState();
    });

    const textEl = document.createElement("div");
    textEl.className = "task-text";
    textEl.contentEditable = "true";
    textEl.textContent = item.text;
    textEl.setAttribute("role", "textbox");
    textEl.setAttribute("aria-label", "Texto da tarefa");

    textEl.addEventListener("focus", () => {
      row.draggable = false;
    });
    textEl.addEventListener("blur", () => {
      row.draggable = true;
    });

    textEl.addEventListener("input", () => {
      item.text = textEl.textContent;
      saveState();
    });

    textEl.addEventListener("paste", (e) => {
      e.preventDefault();
      const plain = (e.clipboardData || window.clipboardData).getData("text/plain");
      document.execCommand("insertText", false, plain);
    });

    textEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        const currentList = row.dataset.list;
        const idx = state.lists[currentList].findIndex((t) => t.id === item.id);
        addTask(currentList, idx + 1);
      } else if (e.key === "Backspace" && textEl.textContent.trim() === "") {
        e.preventDefault();
        const currentList = row.dataset.list;
        const idx = state.lists[currentList].findIndex((t) => t.id === item.id);
        deleteTask(currentList, item.id, Math.max(0, idx - 1));
      }
    });

    const actionsEl = document.createElement("div");
    actionsEl.className = "task-actions";

    const moveBtn = document.createElement("button");
    moveBtn.type = "button";
    moveBtn.className = "task-move";
    moveBtn.title = "Mover para outro dia ou coluna";
    moveBtn.setAttribute("aria-label", "Mover tarefa");
    moveBtn.textContent = "⇄";
    moveBtn.addEventListener("click", () => {
      openMoveDialog(item, row.dataset.list);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "task-delete";
    delBtn.title = "Remover item";
    delBtn.setAttribute("aria-label", "Remover item");
    delBtn.textContent = "×";
    delBtn.addEventListener("click", () => {
      deleteTask(row.dataset.list, item.id);
    });

    actionsEl.append(moveBtn, delBtn);

    row.addEventListener("dragstart", (e) => {
      draggedItemId = item.id;
      draggedFromList = row.dataset.list;
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", item.id);
    });

    row.addEventListener("dragend", () => {
      row.classList.remove("dragging");
      clearDropIndicators();
      draggedItemId = null;
      draggedFromList = null;
    });

    row.addEventListener("dragover", (e) => {
      if (!draggedItemId || draggedItemId === item.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      clearItemDropIndicators();
      const rect = row.getBoundingClientRect();
      const isBefore = e.clientY < rect.top + rect.height / 2;
      row.classList.toggle("drop-before", isBefore);
      row.classList.toggle("drop-after", !isBefore);
    });

    row.addEventListener("drop", (e) => {
      if (!draggedItemId || draggedItemId === item.id) return;
      e.preventDefault();
      e.stopPropagation();
      const targetList = row.dataset.list;
      const rect = row.getBoundingClientRect();
      const insertBefore = e.clientY < rect.top + rect.height / 2;
      moveTask(draggedFromList, draggedItemId, targetList, item.id, insertBefore);
      clearDropIndicators();
    });

    const bodyEl = document.createElement("div");
    bodyEl.className = "task-body";
    bodyEl.appendChild(textEl);

    if (listId === "concluidas" && item.completedAt) {
      const timeBadge = document.createElement("span");
      timeBadge.className = "task-completed-at";
      timeBadge.textContent = `Concluída em ${formatDateTime(item.completedAt)}`;
      bodyEl.appendChild(timeBadge);
    }

    row.append(handle, checkbox, bodyEl, actionsEl);
    return row;
  }

  function addTask(listId, insertIndex = null) {
    const newItem = { id: generateId(), text: "", done: false, completedAt: null, originList: null };
    if (insertIndex === null || insertIndex >= state.lists[listId].length) {
      state.lists[listId].push(newItem);
    } else {
      state.lists[listId].splice(insertIndex, 0, newItem);
    }
    saveState();
    renderList(listId);

    const newEl = document.querySelector(`.task-item[data-id="${newItem.id}"] .task-text`);
    if (newEl) {
      newEl.focus();
    }
  }

  function deleteTask(listId, itemId, focusIndex = null) {
    state.lists[listId] = state.lists[listId].filter((t) => t.id !== itemId);
    saveState();
    renderList(listId);

    if (focusIndex !== null && state.lists[listId][focusIndex]) {
      const targetId = state.lists[listId][focusIndex].id;
      const el = document.querySelector(`.task-item[data-id="${targetId}"] .task-text`);
      if (el) {
        el.focus();
        placeCaretAtEnd(el);
      }
    }
  }

  function moveTask(fromList, itemId, toList, targetItemId = null, insertBefore = true) {
    const sourceArr = state.lists[fromList];
    const fromIdx = sourceArr.findIndex((t) => t.id === itemId);
    if (fromIdx === -1) return;

    const [moved] = sourceArr.splice(fromIdx, 1);
    const destArr = state.lists[toList];

    if (toList === "concluidas") {
      moved.done = true;
      if (!moved.completedAt) {
        moved.completedAt = new Date().toISOString();
      }
      if (fromList !== "concluidas") {
        moved.originList = fromList;
      }
    } else if (fromList === "concluidas") {
      moved.done = false;
      moved.completedAt = null;
    }

    if (targetItemId) {
      let targetIdx = destArr.findIndex((t) => t.id === targetItemId);
      if (targetIdx === -1) {
        destArr.push(moved);
      } else {
        if (!insertBefore) targetIdx += 1;
        destArr.splice(targetIdx, 0, moved);
      }
    } else if (toList === "concluidas") {
      destArr.unshift(moved);
    } else {
      destArr.push(moved);
    }

    saveState();
    renderList(fromList);
    if (toList !== fromList) {
      renderList(toList);
    }
  }

  function clearItemDropIndicators() {
    document.querySelectorAll(".task-item.drop-before, .task-item.drop-after").forEach((el) => {
      el.classList.remove("drop-before", "drop-after");
    });
  }

  function clearDropIndicators() {
    clearItemDropIndicators();
    document.querySelectorAll(".task-list.drag-over").forEach((el) => {
      el.classList.remove("drag-over");
    });
  }

  function placeCaretAtEnd(el) {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // ===== Acordeão dos dias no Mobile =====
  document.querySelectorAll(".day-column").forEach((col) => {
    const dayId = col.dataset.zone;
    const header = col.querySelector(".day-header");
    if (!header || !dayId) return;

    header.addEventListener("click", () => {
      userToggledDays.add(dayId);
      col.classList.toggle("mobile-collapsed");
    });
  });

  // ===== Abas Mobile =====
  document.querySelectorAll(".mobile-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      const targetTab = tabBtn.dataset.tab;
      document.querySelectorAll(".mobile-tab").forEach((b) => b.classList.remove("active"));
      tabBtn.classList.add("active");
      if (workspaceEl) {
        workspaceEl.dataset.activeTab = targetTab;
      }
    });
  });

  // ===== Drag & Drop nas listas =====
  document.querySelectorAll(".task-list").forEach((listEl) => {
    const listId = listEl.dataset.list;

    listEl.addEventListener("dragover", (e) => {
      if (!draggedItemId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      listEl.classList.add("drag-over");
    });

    listEl.addEventListener("dragleave", (e) => {
      if (!listEl.contains(e.relatedTarget)) {
        listEl.classList.remove("drag-over");
      }
    });

    listEl.addEventListener("drop", (e) => {
      if (!draggedItemId) return;
      e.preventDefault();
      moveTask(draggedFromList, draggedItemId, listId, null, true);
      clearDropIndicators();
    });

    listEl.addEventListener("dblclick", (e) => {
      if (e.target === listEl) {
        addTask(listId);
      }
    });
  });

  document.querySelectorAll(".add-item-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      addTask(btn.dataset.add);
    });
  });

  monthYearInput.addEventListener("input", () => {
    state.monthYear = monthYearInput.value;
    saveState();
  });

  document.querySelectorAll(".day-number").forEach((input) => {
    input.addEventListener("input", () => {
      const day = input.dataset.day;
      state.dayNumbers[day] = input.value;
      saveState();
    });
  });

  btnFillWeek.addEventListener("click", () => {
    const today = new Date();
    const jsDay = today.getDay();
    const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMonday);

    const monthFormatter = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" });
    const formatted = monthFormatter.format(monday);
    state.monthYear = formatted.charAt(0).toUpperCase() + formatted.slice(1);

    DAY_IDS.forEach((dayId, index) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + index);
      state.dayNumbers[dayId] = String(d.getDate()).padStart(2, "0");
    });

    saveState();
    renderAll();
  });

  btnExportJson.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2) + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "planner-data.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  btnImportJson.addEventListener("click", () => {
    importJsonInput.value = "";
    importJsonInput.click();
  });

  importJsonInput.addEventListener("change", async () => {
    const file = importJsonInput.files && importJsonInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      state = normalizeState(JSON.parse(text));
      saveState();
      renderAll();
    } catch {
      alert("Não foi possível ler o arquivo JSON.");
    }
  });

  btnCloseMove.addEventListener("click", () => {
    moveDialog.close();
  });

  // ===== Modal GitHub Sync =====
  btnSyncConfig.addEventListener("click", () => {
    const cfg = getGhConfig();
    if (cfg) {
      ghRepoInput.value = cfg.repo;
      ghBranchInput.value = cfg.branch;
      ghPathInput.value = cfg.path;
      ghTokenInput.value = cfg.token;
    }
    if (typeof syncDialog.showModal === "function") {
      syncDialog.showModal();
    }
  });

  btnGhSave.addEventListener("click", async () => {
    const cfg = {
      repo: ghRepoInput.value.trim(),
      branch: ghBranchInput.value.trim() || "main",
      path: ghPathInput.value.trim() || "planner-data.json",
      token: ghTokenInput.value.trim(),
    };
    if (!cfg.repo || !cfg.token) {
      alert("Preencha o repositório (usuario/repo) e o Token.");
      return;
    }
    saveGhConfig(cfg);
    setStatus("Sincronizando...", "");
    try {
      await pullFromGitHub(cfg).catch(() => null);
      await pushToGitHub(cfg);
      syncDialog.close();
    } catch (err) {
      setStatus("Erro no GitHub Sync", "local");
      alert(`Falha ao sincronizar: ${err.message}`);
    }
  });

  btnGhPull.addEventListener("click", async () => {
    const cfg = {
      repo: ghRepoInput.value.trim(),
      branch: ghBranchInput.value.trim() || "main",
      path: ghPathInput.value.trim() || "planner-data.json",
      token: ghTokenInput.value.trim(),
    };
    if (!cfg.repo || !cfg.token) {
      alert("Preencha o repositório (usuario/repo) e o Token.");
      return;
    }
    saveGhConfig(cfg);
    setStatus("Puxando do GitHub...", "");
    try {
      state = await pullFromGitHub(cfg);
      saveToLocalStorage();
      renderAll();
      setStatus("Sincronizado", "synced");
      syncDialog.close();
    } catch (err) {
      setStatus("Erro ao puxar", "local");
      alert(`Falha ao puxar: ${err.message}`);
    }
  });

  btnClearAll.addEventListener("click", () => {
    if (typeof clearDialog.showModal === "function") {
      clearDialog.showModal();
    } else if (window.confirm("Limpar todo o planner?")) {
      state = createEmptyState();
      saveState();
      renderAll();
    }
  });

  clearDialog.addEventListener("close", () => {
    if (clearDialog.returnValue === "confirm") {
      state = createEmptyState();
      saveState();
      renderAll();
    }
  });

  btnPrint.addEventListener("click", () => {
    window.print();
  });

  initData();
})();
