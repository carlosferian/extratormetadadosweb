/* ==========================================================================
   FRONTEND CLIENT LOGIC: EXTRATOR METADADOS DUBLIN CORE
   Handles: State management, API synchronization, DOM rendering, 
            Dynamic search/filters, Stepper animation, Log streaming
   ========================================================================== */

// Client State
let appState = 'idle'; // 'idle', 'connecting', 'processing'
let tableRowsData = [];
let selectedRows = new Set();
let startTime = 0;

// Vision/Multimodal Ollama Models helper
const VISION_MODELS = ['llava', 'bakllava', 'moondream', 'cogvlm', 'vision', 'llama3.2-vision', 'minicpm'];

// DOM Elements
const folderPathInput = document.getElementById('folderPath');
const btnConnect = document.getElementById('btnConnect');
const dataTable = document.getElementById('dataTable');
const tableBody = document.getElementById('tableBody');
const selectAllCheckbox = document.getElementById('selectAllCheckbox');
const selectionStatus = document.getElementById('selectionStatus');
const tableSearch = document.getElementById('tableSearch');
const statusFilter = document.getElementById('statusFilter');

// Actions
const btnBulkSim = document.getElementById('btnBulkSim');
const btnBulkNao = document.getElementById('btnBulkNao');
const btnDescribe = document.getElementById('btnDescribe');
const btnCancel = document.getElementById('btnCancel');
const btnExport = document.getElementById('btnExport');
const chkForce = document.getElementById('chkForce');

// Stats Cards
const statTotal = document.getElementById('statTotal');
const statProcessed = document.getElementById('statProcessed');
const statSkipped = document.getElementById('statSkipped');
const statTime = document.getElementById('statTime');

// Stepper & Active Card
const stepperCard = document.getElementById('stepperCard');
const activeCard = document.getElementById('activeCard');
const activeIcon = document.getElementById('activeIcon');
const activeName = document.getElementById('activeName');
const activeStatus = document.getElementById('activeStatus');
const progressFill = document.getElementById('progressFill');
const progressPercent = document.getElementById('progressPercent');

// Configs
const ollamaUrlInput = document.getElementById('ollamaUrl');
const ollamaModelSelect = document.getElementById('ollamaModel');
const btnSaveSettings = document.getElementById('btnSaveSettings');
const modelVisionAlert = document.getElementById('modelVisionAlert');
const ollamaStatusBadge = document.getElementById('ollamaStatus');

// Log Console
const logBody = document.getElementById('logBody');
const btnToggleLog = document.getElementById('btnToggleLog');
const logArea = document.getElementById('logArea');

// Themes
const btnThemeLight = document.getElementById('btnThemeLight');
const btnThemeDark = document.getElementById('btnThemeDark');
const btnThemeBlue = document.getElementById('btnThemeBlue');

/* ==========================================================================
   INITIALIZATION & SETTINGS
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  setupEventHandlers();
  loadSettings();
  initTheme();
});

function setupEventHandlers() {
  btnConnect.addEventListener('click', connectFolder);
  btnSaveSettings.addEventListener('click', saveSettings);
  btnBulkSim.addEventListener('click', () => bulkToggleRepository(true));
  btnBulkNao.addEventListener('click', () => bulkToggleRepository(false));
  btnDescribe.addEventListener('click', startProcessing);
  btnCancel.addEventListener('click', cancelProcessing);
  btnExport.addEventListener('click', exportCsv);
  
  // Search and Filters
  tableSearch.addEventListener('input', filterTable);
  statusFilter.addEventListener('change', filterTable);
  
  // Table Checkboxes
  selectAllCheckbox.addEventListener('change', toggleSelectAll);
  
  // Terminal log folding
  btnToggleLog.addEventListener('click', () => {
    logBody.classList.toggle('collapsed');
    document.querySelector('.log-toggle-icon').classList.toggle('collapsed');
  });

  // Model change checks for multimodal alerts
  ollamaModelSelect.addEventListener('change', () => {
    checkModelVision(ollamaModelSelect.value);
  });

  // Themes
  btnThemeLight.addEventListener('click', () => changeTheme('theme-light', btnThemeLight));
  btnThemeDark.addEventListener('click', () => changeTheme('theme-dark', btnThemeDark));
  btnThemeBlue.addEventListener('click', () => changeTheme('theme-deep-blue', btnThemeBlue));
}

// Themes Controller
function initTheme() {
  const savedTheme = localStorage.getItem('extrator-theme') || 'theme-deep-blue';
  document.body.className = savedTheme;
  
  document.querySelectorAll('.theme-btn').forEach(btn => btn.classList.remove('active'));
  if (savedTheme === 'theme-light') btnThemeLight.classList.add('active');
  else if (savedTheme === 'theme-dark') btnThemeDark.classList.add('active');
  else btnThemeBlue.classList.add('active');
}

function changeTheme(themeName, activeBtn) {
  document.body.className = themeName;
  localStorage.setItem('extrator-theme', themeName);
  
  document.querySelectorAll('.theme-btn').forEach(btn => btn.classList.remove('active'));
  activeBtn.classList.add('active');
  addLog(`🎨 Tema alterado para: <strong>${themeName.replace('theme-', '').toUpperCase()}</strong>`, 'system');
}

// Fetch backend configurations
async function loadSettings() {
  try {
    const res = await fetch('/api/settings');
    if (!res.ok) throw new Error();
    const config = await res.json();
    
    ollamaUrlInput.value = config.ollamaUrl || 'http://localhost:11434';
    
    // Once settings are loaded, fetch available models from Ollama
    await fetchOllamaModels(config.ollamaModel);
  } catch (err) {
    addLog("⚠ Falha ao conectar ao servidor local Express.", "error");
  }
}

async function fetchOllamaModels(selectedModel) {
  try {
    const res = await fetch('/api/ollama-models');
    const data = await res.json();
    
    ollamaModelSelect.innerHTML = '';
    
    if (data.active) {
      ollamaStatusBadge.className = "ollama-status-badge active";
      ollamaStatusBadge.querySelector('.status-label').textContent = "Ollama Online";
      
      if (data.models && data.models.length > 0) {
        data.models.forEach(model => {
          const opt = document.createElement('option');
          opt.value = model;
          opt.textContent = model;
          if (model === selectedModel) {
            opt.selected = true;
          }
          ollamaModelSelect.appendChild(opt);
        });
        
        checkModelVision(ollamaModelSelect.value);
        addLog(`🔌 Conectado ao Ollama local. ${data.models.length} modelo(s) encontrado(s).`, "success");
      } else {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Nenhum modelo baixado no Ollama';
        ollamaModelSelect.appendChild(opt);
        addLog("⚠ Ollama ativo, mas não possui modelos baixados. Use 'ollama pull <modelo>' no terminal.", "warning");
      }
    } else {
      setOllamaOffline(data.error);
    }
  } catch (err) {
    setOllamaOffline(err.message);
  }
}

function setOllamaOffline(errMsg) {
  ollamaStatusBadge.className = "ollama-status-badge inactive";
  ollamaStatusBadge.querySelector('.status-label').textContent = "Ollama Offline";
  
  ollamaModelSelect.innerHTML = '<option value="">Ollama inacessível</option>';
  modelVisionAlert.style.display = 'none';
  addLog(`❌ Erro de conexão com Ollama em ${ollamaUrlInput.value}: ${errMsg || "Verifique se o Ollama está ligado."}`, "error");
}

function checkModelVision(modelName) {
  if (!modelName) {
    modelVisionAlert.style.display = 'none';
    return;
  }
  const isVision = VISION_MODELS.some(k => modelName.toLowerCase().includes(k));
  if (isVision) {
    modelVisionAlert.style.display = 'flex';
  } else {
    modelVisionAlert.style.display = 'none';
  }
}

async function saveSettings() {
  const config = {
    provider: 'ollama',
    ollamaUrl: ollamaUrlInput.value.trim(),
    ollamaModel: ollamaModelSelect.value
  };

  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config)
    });
    if (!res.ok) throw new Error();
    const data = await res.json();
    addLog(`✅ Configurações salvas: ${data.message}`, "success");
    
    // Refresh models list based on new URL
    await fetchOllamaModels(config.ollamaModel);
  } catch (err) {
    addLog("❌ Falha ao salvar configurações.", "error");
  }
}

/* ==========================================================================
   FOLDER CONNECTION & MAPPING
   ========================================================================== */

async function connectFolder() {
  const folderPath = folderPathInput.value.trim();
  if (!folderPath) {
    addLog("⚠ Forneça o caminho da pasta local no seu computador.", "warning");
    return;
  }

  appState = 'connecting';
  btnConnect.disabled = true;
  addLog(`📁 Conectando à pasta local: <strong>${folderPath}</strong>...`, "info");
  
  try {
    const res = await fetch('/api/connect-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath })
    });
    
    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.error || "Falha ao ler pasta.");
    }

    const data = await res.json();
    tableRowsData = data.rows || [];
    selectedRows.clear();
    
    addLog(data.message, "success");
    renderTable();
    updateStats();
    
    // Enable relevant toolbar controls
    btnDescribe.disabled = tableRowsData.length === 0;
    btnExport.disabled = tableRowsData.length === 0;

  } catch (err) {
    addLog(`❌ Erro ao ler pasta: ${err.message}`, "error");
    tableBody.innerHTML = `<tr><td colspan="6" class="no-data-msg" style="color: #ef4444;">❌ Falha ao conectar: ${err.message}</td></tr>`;
    btnDescribe.disabled = true;
    btnExport.disabled = true;
  } finally {
    btnConnect.disabled = false;
    appState = 'idle';
  }
}

/* ==========================================================================
   TABLE RENDERING & LOGIC
   ========================================================================== */

function renderTable() {
  const filtered = applyFilters(tableRowsData);
  tableBody.innerHTML = '';
  
  if (filtered.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="6" class="no-data-msg">Nenhum arquivo corresponde aos filtros atuais.</td></tr>';
    updateSelectionCounter();
    return;
  }

  filtered.forEach(row => {
    const tr = document.createElement('tr');
    tr.id = `row-${row.rowNum}`;
    
    // Clique na linha muda checkbox (UX aprimorado)
    tr.addEventListener('click', (e) => {
      if (e.target.type !== 'checkbox' && !e.target.classList.contains('rep-badge')) {
        const cb = tr.querySelector('.row-checkbox');
        cb.checked = !cb.checked;
        handleCheckboxChange(cb);
      }
    });

    // Coluna 1: Checkbox
    const tdCheck = document.createElement('td');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'row-checkbox';
    cb.dataset.rownum = row.rowNum;
    cb.checked = selectedRows.has(row.rowNum);
    cb.addEventListener('change', () => handleCheckboxChange(cb));
    tdCheck.appendChild(cb);
    tr.appendChild(tdCheck);

    // Coluna 2: Repositório (SIM/NÃO)
    const tdRep = document.createElement('td');
    const repBadge = document.createElement('span');
    repBadge.className = `rep-badge ${row.repository === 'SIM' ? 'rep-sim' : 'rep-nao'}`;
    repBadge.textContent = row.repository;
    
    // Toggle rápido de SIM/NÃO ao clicar no badge
    repBadge.addEventListener('click', async (e) => {
      e.stopPropagation();
      await toggleSingleRepository(row.rowNum, row.repository !== 'SIM');
    });
    
    tdRep.appendChild(repBadge);
    tr.appendChild(tdRep);

    // Coluna 3: Nome do arquivo (caminho local relativo)
    const tdFile = document.createElement('td');
    const icon = getFileIcon(row.filename);
    tdFile.innerHTML = `<span style="margin-right: 8px;">${icon}</span>${row.filename}`;
    tdFile.title = row.filename;
    tr.appendChild(tdFile);

    // Coluna 4: Status
    const tdStatus = document.createElement('td');
    const statusBadge = document.createElement('span');
    let statusClass = 'status-pendente';
    if (row.status === 'Concluído') statusClass = 'status-concluido';
    if (row.status === 'Ignorado') statusClass = 'status-ignorado';
    statusBadge.className = `status-badge ${statusClass}`;
    statusBadge.textContent = row.status;
    tdStatus.appendChild(statusBadge);
    tr.appendChild(tdStatus);

    // Coluna 5: Título Dublin Core
    const tdTitle = document.createElement('td');
    tdTitle.textContent = row.title || '-';
    tdTitle.title = row.title || '';
    tr.appendChild(tdTitle);

    // Coluna 6: Data de Processamento
    const tdDate = document.createElement('td');
    tdDate.textContent = row.date || '-';
    tr.appendChild(tdDate);

    tableBody.appendChild(tr);
  });

  updateSelectionCounter();
}

function handleCheckboxChange(cb) {
  const rowNum = parseInt(cb.dataset.rownum);
  if (cb.checked) {
    selectedRows.add(rowNum);
  } else {
    selectedRows.delete(rowNum);
  }
  updateSelectionCounter();
  
  // Atualiza estado do checkbox geral
  const totalOnScreen = document.querySelectorAll('.row-checkbox').length;
  const selectedOnScreen = document.querySelectorAll('.row-checkbox:checked').length;
  selectAllCheckbox.checked = totalOnScreen > 0 && totalOnScreen === selectedOnScreen;
}

function toggleSelectAll() {
  const isChecked = selectAllCheckbox.checked;
  const checkboxes = document.querySelectorAll('.row-checkbox');
  
  checkboxes.forEach(cb => {
    cb.checked = isChecked;
    const rowNum = parseInt(cb.dataset.rownum);
    if (isChecked) {
      selectedRows.add(rowNum);
    } else {
      selectedRows.delete(rowNum);
    }
  });
  
  updateSelectionCounter();
}

function updateSelectionCounter() {
  const count = selectedRows.size;
  const total = tableRowsData.length;
  selectionStatus.textContent = `${count} arquivo(s) selecionado(s) de ${total} total.`;
  
  // Habilita ou desabilita botões de lote
  btnBulkSim.disabled = count === 0;
  btnBulkNao.disabled = count === 0;
}

function applyFilters(rows) {
  const query = tableSearch.value.toLowerCase().trim();
  const status = statusFilter.value;
  
  return rows.filter(row => {
    const matchesSearch = row.filename.toLowerCase().includes(query) || 
                          (row.title && row.title.toLowerCase().includes(query));
    const matchesStatus = status === 'todos' || row.status === status;
    return matchesSearch && matchesStatus;
  });
}

function filterTable() {
  renderTable();
}

function getFileIcon(filename) {
  if (!filename) return '📝';
  const ext = filename.split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tiff'].includes(ext)) return '🖼️';
  if (ext === 'pdf') return '📄';
  if (['doc', 'docx', 'odt', 'txt', 'rtf'].includes(ext)) return '📝';
  if (['xls', 'xlsx', 'ods', 'csv', 'tsv'].includes(ext)) return '📊';
  if (['zip', 'rar', 'tar', 'gz', '7z'].includes(ext)) return '📦';
  return '📄';
}

/* ==========================================================================
   METADATA DATABASE MANIPULATIONS
   ========================================================================== */

async function toggleSingleRepository(rowNum, newValue) {
  const folderPath = folderPathInput.value.trim();
  try {
    const res = await fetch('/api/update-repository', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folderPath,
        rowNums: [rowNum],
        value: newValue
      })
    });
    
    if (!res.ok) throw new Error();
    
    // Update local rows state without reloading
    const idx = rowNum - 2;
    if (tableRowsData[idx]) {
      tableRowsData[idx].repository = newValue ? 'SIM' : 'NÃO';
    }
    
    renderTable();
  } catch (err) {
    addLog(`❌ Falha ao atualizar repositório da linha ${rowNum}.`, "error");
  }
}

async function bulkToggleRepository(value) {
  if (selectedRows.size === 0) return;
  
  const folderPath = folderPathInput.value.trim();
  const rowNums = Array.from(selectedRows);
  const valStr = value ? 'SIM' : 'NÃO';
  
  addLog(`📥 Atualizando ${rowNums.length} linha(s) para Repositório = <strong>${valStr}</strong>...`, "info");
  
  try {
    const res = await fetch('/api/update-repository', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folderPath,
        rowNums,
        value
      })
    });
    
    if (!res.ok) throw new Error();
    const data = await res.json();
    
    // Update memory
    rowNums.forEach(rowNum => {
      const idx = rowNum - 2;
      if (tableRowsData[idx]) {
        tableRowsData[idx].repository = valStr;
      }
    });
    
    selectedRows.clear();
    selectAllCheckbox.checked = false;
    
    addLog(`✅ ${data.message}`, "success");
    renderTable();
  } catch (err) {
    addLog("❌ Falha ao atualizar em lote.", "error");
  }
}

/* ==========================================================================
   METADATA EXTRACTION CONTROLLER (QUEUE QUEUE)
   ========================================================================== */

async function startProcessing() {
  const folderPath = folderPathInput.value.trim();
  const forceReprocess = chkForce.checked;
  const selectedRowNums = selectedRows.size > 0 ? Array.from(selectedRows) : null;
  
  appState = 'processing';
  setBusyUI(true);
  addLog("🤖 Inicializando fila de processamento local...", "info");
  
  startTime = Date.now();
  stepperCard.style.display = 'block';
  activeCard.style.display = 'block';
  updateProgress(0, 1);
  updateActiveFileCard('🤖', 'Fila de Metadados', 'Carregando fila...', 1);

  try {
    const res = await fetch('/api/process-init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        folderPath,
        forceReprocess,
        selectedRowNums
      })
    });

    if (!res.ok) throw new Error("Falha ao inicializar fila.");
    const data = await res.json();
    
    addLog(data.message, data.done ? "success" : "info");
    
    if (!data.done) {
      updateProgress(0, data.total);
      if (data.analyzingNext) {
        addLog(`🔍 Analisando: <strong>${data.analyzingNext}</strong>...`, "info");
        const nextIcon = getFileIcon(data.analyzingNext);
        updateActiveFileCard(nextIcon, data.analyzingNext, 'Lendo conteúdo do arquivo...', 1);
      }
      // Start loop
      await processNextStep(data.total);
    } else {
      finishProcessing();
    }
  } catch (err) {
    addLog(`❌ Falha na fila: ${err.message}`, "error");
    finishProcessing();
  }
}

async function processNextStep(totalFiles) {
  if (appState !== 'processing') return;

  // Visual helper step animation
  const currentName = activeName.textContent;
  const icon = getFileIcon(currentName);
  updateActiveFileCard(icon, currentName, 'Consultando modelo local (Dublin Core)...', 3);

  try {
    const res = await fetch('/api/process-step', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });

    if (!res.ok) throw new Error("Erro na conexão da etapa.");
    const result = await res.json();
    
    // Log messages to console
    if (result.messages && result.messages.length > 0) {
      result.messages.forEach(msg => {
        addLog(msg.text, msg.type);
      });
    }

    const currentDone = result.processedCount + result.skippedCount;
    updateProgress(currentDone, totalFiles);
    
    statProcessed.textContent = result.processedCount;
    statSkipped.textContent = result.skippedCount;

    // Time estimate logic
    if (result.processedCount > 0 && currentDone < totalFiles) {
      const elapsedMs = Date.now() - startTime;
      const avgMs = elapsedMs / result.processedCount;
      const remaining = totalFiles - currentDone;
      const remSecs = Math.round((avgMs * remaining) / 1000);
      
      if (remSecs > 0) {
        const mins = Math.floor(remSecs / 60);
        const secs = remSecs % 60;
        statTime.textContent = `${mins}m ${secs}s`;
      } else {
        statTime.textContent = 'Poucos seg';
      }
    }

    if (!result.done) {
      if (result.analyzingNext) {
        addLog(`🔍 Analisando: <strong>${result.analyzingNext}</strong>...`, "info");
        const nextIcon = getFileIcon(result.analyzingNext);
        updateActiveFileCard(nextIcon, result.analyzingNext, 'Lendo conteúdo do arquivo...', 1);
      }
      // Next tick
      setTimeout(() => processNextStep(totalFiles), 200);
    } else {
      finishProcessing();
    }
  } catch (err) {
    addLog(`❌ Erro crítico no passo de processamento: ${err.message}`, "error");
    finishProcessing();
  }
}

async function cancelProcessing() {
  if (appState !== 'processing') return;
  addLog("🛑 Solicitando cancelamento da fila...", "warning");
  
  try {
    const res = await fetch('/api/process-cancel', { method: 'POST' });
    const data = await res.json();
    addLog(`✅ ${data.message}`, "success");
  } catch (_) {}
  
  finishProcessing();
}

function finishProcessing() {
  appState = 'idle';
  setBusyUI(false);
  
  statTime.textContent = '0m 0s';
  updateActiveFileCard('✓', 'Processamento Finalizado', 'Lote finalizado com sucesso!', 4);
  
  // Refresh data by reconnecting folder softly
  connectFolder();
  
  setTimeout(() => {
    if (appState === 'idle') {
      activeCard.style.display = 'none';
      stepperCard.style.display = 'none';
    }
  }, 6000);
}

/* ==========================================================================
   EXPORT AND UTILS
   ========================================================================== */

async function exportCsv() {
  const folderPath = folderPathInput.value.trim();
  addLog("📥 Solicitando exportação de metadados para Archivematica...", "info");
  
  try {
    const res = await fetch('/api/export-csv', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Erro ao exportar CSV.");
    }

    const data = await res.json();
    addLog(`✅ <strong>CSV Gerado com sucesso!</strong> ${data.message}`, "success");
    addLog(`📂 Localização: <code>${folderPath}\\metadata.csv</code>`, "normal");
  } catch (err) {
    addLog(`❌ Falha ao exportar CSV: ${err.message}`, "error");
  }
}

function updateProgress(done, total) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  progressPercent.textContent = `${pct}%`;
  progressFill.style.width = `${pct}%`;
}

function updateActiveFileCard(icon, name, statusText, step) {
  activeIcon.textContent = icon;
  activeName.textContent = name;
  activeName.title = name;
  activeStatus.textContent = statusText;
  
  // Update Stepper steps
  for (let i = 1; i <= 4; i++) {
    const el = document.getElementById(`step${i}`);
    if (!el) continue;
    el.classList.remove('active', 'completed');
    if (i < step) {
      el.classList.add('completed');
    } else if (i === step) {
      el.classList.add('active');
    }
  }
}

function updateStats() {
  statTotal.textContent = tableRowsData.length;
  
  let processed = 0;
  let skipped = 0;
  
  tableRowsData.forEach(row => {
    if (row.status === 'Concluído') processed++;
    if (row.status === 'Ignorado') skipped++;
  });
  
  statProcessed.textContent = processed;
  statSkipped.textContent = skipped;
}

function setBusyUI(isBusy) {
  btnConnect.disabled = isBusy;
  btnDescribe.disabled = isBusy;
  btnExport.disabled = isBusy;
  folderPathInput.disabled = isBusy;
  chkForce.disabled = isBusy;
  ollamaUrlInput.disabled = isBusy;
  ollamaModelSelect.disabled = isBusy;
  btnSaveSettings.disabled = isBusy;
  
  if (isBusy) {
    btnDescribe.style.display = 'none';
    btnCancel.style.display = 'flex';
  } else {
    btnDescribe.style.display = 'flex';
    btnCancel.style.display = 'none';
  }
}

// Log Writer
function addLog(message, type = 'normal') {
  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  entry.innerHTML = `[${new Date().toLocaleTimeString()}] ${message}`;
  logArea.appendChild(entry);
  
  // Auto scroll
  logArea.scrollTop = logArea.scrollHeight;
}
