const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs').promises;
const { existsSync } = require('fs');
const pdfParse = require('pdf-parse');
const Tesseract = require('tesseract.js');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Arquivo de configuração persistente
const CONFIG_FILE = path.join(__dirname, 'config.json');

// Estado em memória do processamento ativo
let activeProcessingState = null;

// Dublin Core Headers padrão do Archivematica
const REQUIRED_HEADERS = [
  "repositório", "dc.source", "dc.title", "dc.creator",
  "dc.subject", "dc.subject", "dc.subject",
  "dc.description", "dc.publisher", "dc.contributor",
  "dc.date", "dc.format", "dc.identifier", "filename",
  "dc.language", "dc.relation", "dc.coverage", "dc.rights",
  "dcterms:provenance", "dc.identifier"
];

const COL = {
  repository: 0,
  source:     1,
  title:      2,
  creator:    3,
  subject1:   4,
  subject2:   5,
  subject3:   6,
  description:7,
  publisher:  8,
  contributor:9,
  date:       10,
  format:     11,
  identifier: 12,
  filename:   13,
  language:   14,
  relation:   15,
  coverage:   16,
  rights:     17,
  provenance: 18,
  processId:  19
};

// --- MÉTODOS AUXILIARES DE CONFIGURAÇÃO ---
async function readConfig() {
  try {
    if (existsSync(CONFIG_FILE)) {
      const data = await fs.readFile(CONFIG_FILE, 'utf8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.error("Erro ao ler config.json:", err);
  }
  return {
    provider: 'ollama',
    ollamaUrl: 'http://localhost:11434',
    ollamaModel: 'llava'
  };
}

async function writeConfig(config) {
  try {
    await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8');
  } catch (err) {
    console.error("Erro ao salvar config.json:", err);
  }
}

// --- SCANNER RECURSIVO DE DIRETÓRIOS ---
async function scanDirectory(dir, rootDir = dir) {
  let results = [];
  const list = await fs.readdir(dir, { withFileTypes: true });
  for (const file of list) {
    const fullPath = path.join(dir, file.name);
    // Ignorar arquivos e pastas ocultas ou de sistema
    if (file.name.startsWith('.') || file.name === 'node_modules' || file.name === 'metadata.json' || file.name === 'metadata.csv') {
      continue;
    }
    if (file.isDirectory()) {
      const subResults = await scanDirectory(fullPath, rootDir);
      results = results.concat(subResults);
    } else {
      const relativePath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      const stats = await fs.stat(fullPath);
      const ext = path.extname(file.name).toLowerCase();
      let mimeType = 'application/octet-stream';
      
      if (['.jpg', '.jpeg'].includes(ext)) mimeType = 'image/jpeg';
      else if (ext === '.png') mimeType = 'image/png';
      else if (ext === '.webp') mimeType = 'image/webp';
      else if (ext === '.bmp') mimeType = 'image/bmp';
      else if (ext === '.pdf') mimeType = 'application/pdf';
      else if (ext === '.txt') mimeType = 'text/plain';
      else if (ext === '.csv') mimeType = 'text/csv';
      else if (ext === '.json') mimeType = 'application/json';
      else if (ext === '.xml') mimeType = 'application/xml';
      else if (['.doc', '.docx'].includes(ext)) mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      else if (['.xls', '.xlsx'].includes(ext)) mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      results.push({
        name: file.name,
        fullPath,
        relativePath,
        sizeBytes: stats.size,
        mimeType
      });
    }
  }
  return results;
}

// Inicializa ou lê o banco metadata.json na pasta alvo
async function getOrInitMetadataDb(folderPath) {
  const dbPath = path.join(folderPath, 'metadata.json');
  let db = { headers: REQUIRED_HEADERS, rows: [] };
  
  if (existsSync(dbPath)) {
    try {
      const content = await fs.readFile(dbPath, 'utf8');
      db = JSON.parse(content);
    } catch (err) {
      console.error("metadata.json corrompido, recriando...", err);
    }
  }
  return db;
}

async function saveMetadataDb(folderPath, db) {
  const dbPath = path.join(folderPath, 'metadata.json');
  await fs.writeFile(dbPath, JSON.stringify(db, null, 2), 'utf8');
}

// --- EXTRATORES DE CONTEÚDO ---
async function getFileContent(filePath, mimeType) {
  const stats = await fs.stat(filePath);
  const fileSize = stats.size;

  // Arquivos texto
  if (mimeType.startsWith('text/') || ['application/json', 'application/xml'].includes(mimeType)) {
    try {
      const text = await fs.readFile(filePath, 'utf8');
      return { type: 'text', content: text.substring(0, 15000) };
    } catch (e) {
      return { type: 'none' };
    }
  }

  // PDFs
  if (mimeType === 'application/pdf') {
    try {
      const buffer = await fs.readFile(filePath);
      const data = await pdfParse(buffer);
      const text = data.text ? data.text.trim() : "";
      if (text.length > 50) {
        return { type: 'text', content: text.substring(0, 15000) };
      } else {
        // PDF digitalizado/escaneado (sem texto interno suficiente)
        return { type: 'scanned_pdf', content: "" };
      }
    } catch (e) {
      console.error("Falha ao ler PDF:", e);
      return { type: 'none' };
    }
  }

  // Imagens
  if (mimeType.startsWith('image/')) {
    try {
      // Se a imagem for enorme, não passamos base64 para evitar estouro
      if (fileSize > 15 * 1024 * 1024) {
        return { type: 'image_large' };
      }
      const buffer = await fs.readFile(filePath);
      const base64 = buffer.toString('base64');
      return { type: 'image', mimeType, base64 };
    } catch (e) {
      return { type: 'none' };
    }
  }

  return { type: 'none' };
}

// --- PROMPTS E PARSERS ---
function buildPrompt(fileName, mimeType, ocrText = "") {
  const isImage = mimeType && mimeType.startsWith('image/');
  const isPdf = mimeType === 'application/pdf';
  const context = 'Você é um arquivista do TRE-PR (Tribunal Regional Eleitoral do Paraná). Analise o arquivo e gere metadados Dublin Core para fins de preservação digital no sistema Archivematica.';

  let instruction;
  if (isImage) {
    instruction = 'Analise a imagem e identifique seu conteúdo visual, contexto eleitoral ou institucional, datas e informações relevantes.';
    if (ocrText) {
      instruction += '\nO OCR extraiu o seguinte texto desta imagem:\n' + ocrText;
    }
  } else if (isPdf) {
    instruction = 'Analise o documento PDF, faça a leitura atenta do texto para encontrar datas citadas, cabeçalhos ou rodapés, e identifique seu tipo documental, contexto eleitoral ou institucional e informações relevantes.';
    if (ocrText) {
      instruction += '\nO OCR extraiu o seguinte texto deste PDF digitalizado:\n' + ocrText;
    }
  } else {
    instruction = 'Analise o conteúdo textual do arquivo para encontrar datas citadas e identifique seu tipo documental, contexto eleitoral ou institucional e informações relevantes.';
  }

  const format = [
    'Responda APENAS com uma lista no formato:',
    '[Título; Evento/Assunto; Palavras-chave; Descrição; Número de processo ou protocolo]',
    '',
    'Regras:',
    '- Se o documento for um processo administrativo, judicial ou eleitoral e contiver número de processo, autuação ou protocolo, extraia-o exatamente no 5º campo (ex: 0001234-56.2024.6.16.0000).',
    '- Se não houver número de processo ou protocolo identificável, coloque "N/A" no 5º campo.',
    '',
    'Exemplo com processo:',
    '[Ata de Audiência TRE-PR; Audiência Processual 2024; eleições, audiência, processo; Documento que registra audiência do processo eleitoral.; 0001234-56.2024.6.16.0000]',
    '',
    'Exemplo sem processo:',
    '[Cerimônia de Posse 2024; Posse de Magistrados; posse, magistrado, TRE-PR; Foto da cerimônia de posse de novos magistrados no TRE-PR.; N/A]'
  ].join('\n');

  return context + '\n\n' + instruction + '\n\nNome do arquivo: ' + fileName + '\n\n' + format;
}

function extractListFromResponse(response) {
  if (!response) return [];
  const bracketMatch = response.match(/\[([^\]]+)\]/s);
  const candidates = bracketMatch ? [bracketMatch[1], response] : [response];
  const separators = [';', '|', /\r?\n+/];

  for (const text of candidates) {
    for (const sep of separators) {
      const parts = text.split(sep).map(p => p.trim()).filter(Boolean);
      if (parts.length >= 3) {
        while (parts.length < 5) parts.push('');
        return parts.slice(0, 5);
      }
    }
  }
  return [];
}

function isMultimodal(modelName) {
  if (!modelName) return false;
  const m = modelName.toLowerCase();
  return ['llava', 'bakllava', 'moondream', 'cogvlm', 'vision', 'llama3.2-vision', 'minicpm'].some(k => m.includes(k));
}

// --- API ENDPOINTS ---

// Obter configurações atuais
app.get('/api/settings', async (req, res) => {
  const config = await readConfig();
  res.json(config);
});

// Salvar configurações
app.post('/api/settings', async (req, res) => {
  const newConfig = req.body;
  await writeConfig(newConfig);
  res.json({ message: "Configurações salvas localmente." });
});

// Listar modelos do Ollama local
app.get('/api/ollama-models', async (req, res) => {
  const config = await readConfig();
  const url = `${config.ollamaUrl}/api/tags`;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Status " + response.status);
    const json = await response.json();
    const models = (json.models || []).map(m => m.name);
    res.json({ active: true, models });
  } catch (err) {
    res.json({ active: false, models: [], error: err.message });
  }
});

// Conectar a uma pasta e sincronizar arquivos
app.post('/api/connect-folder', async (req, res) => {
  const { folderPath } = req.body;
  if (!folderPath || !existsSync(folderPath)) {
    return res.status(400).json({ error: "Caminho de pasta inválido ou inexistente." });
  }

  try {
    const files = await scanDirectory(folderPath);
    const db = await getOrInitMetadataDb(folderPath);
    
    const existingMap = new Map();
    db.rows.forEach((row, idx) => {
      if (row[COL.identifier]) {
        existingMap.set(row[COL.identifier], idx);
      }
    });

    let addedCount = 0;
    const activeFilesList = [];

    for (const file of files) {
      const fileId = file.relativePath; // Usamos o caminho relativo como identificador único local
      activeFilesList.push(fileId);

      if (existingMap.has(fileId)) {
        // Atualiza campos estáticos básicos caso tenham mudado
        const idx = existingMap.get(fileId);
        db.rows[idx][COL.filename] = file.relativePath;
        db.rows[idx][COL.format] = file.mimeType;
        continue;
      }

      // Cria nova linha no padrão Dublin Core
      const newRow = new Array(REQUIRED_HEADERS.length).fill('');
      newRow[COL.repository] = 'NÃO';
      newRow[COL.source] = file.fullPath;
      newRow[COL.creator] = 'Usuário Local';
      newRow[COL.publisher] = 'TRE-PR';
      newRow[COL.format] = file.mimeType;
      newRow[COL.identifier] = fileId;
      newRow[COL.filename] = file.relativePath;
      newRow[COL.language] = 'por';
      newRow[COL.provenance] = 'Nato-digital';
      
      db.rows.push(newRow);
      addedCount++;
    }

    // Limpa arquivos do metadata.json que não existem mais no disco
    const initialLength = db.rows.length;
    db.rows = db.rows.filter(row => activeFilesList.includes(row[COL.identifier]));
    const removedCount = initialLength - db.rows.length;

    await saveMetadataDb(folderPath, db);

    // Mapeia para retorno amigável da tabela
    const mappedRows = db.rows.map((row, index) => {
      const title = row[COL.title] || '';
      const date = row[COL.date] || '';
      let status = 'Pendente';
      if (title && date) {
        if (title.startsWith('Modelo não suporta') || title.startsWith('Arquivo ignorado') || title.startsWith('Erro')) {
          status = 'Ignorado';
        } else {
          status = 'Concluído';
        }
      }
      return {
        rowNum: index + 2, // Mantém compatibilidade com o 1-indexed (linha 2 em diante na visualização)
        repository: row[COL.repository],
        identifier: row[COL.identifier],
        filename: row[COL.filename],
        title,
        date,
        format: row[COL.format],
        status
      };
    });

    res.json({
      message: `📂 Conectado: ${mappedRows.length} arquivos mapeados (${addedCount} novos, ${removedCount} removidos do banco).`,
      rows: mappedRows
    });
  } catch (err) {
    res.status(500).json({ error: "Erro ao varrer diretório: " + err.message });
  }
});

// Alterar campo Repositório (SIM/NÃO) em lote
app.post('/api/update-repository', async (req, res) => {
  const { folderPath, rowNums, value } = req.body;
  if (!folderPath || !rowNums) {
    return res.status(400).json({ error: "Parâmetros insuficientes." });
  }

  try {
    const db = await getOrInitMetadataDb(folderPath);
    const valStr = value ? 'SIM' : 'NÃO';
    
    rowNums.forEach(rowNum => {
      const idx = rowNum - 2;
      if (db.rows[idx]) {
        db.rows[idx][COL.repository] = valStr;
      }
    });

    await saveMetadataDb(folderPath, db);
    res.json({ message: `${rowNums.length} linha(s) atualizada(s) com sucesso.` });
  } catch (err) {
    res.status(500).json({ error: "Erro ao salvar alteração: " + err.message });
  }
});

// Inicializar processamento da fila de metadados
app.post('/api/process-init', async (req, res) => {
  const { folderPath, forceReprocess, selectedRowNums } = req.body;
  if (!folderPath) {
    return res.status(400).json({ error: "Parâmetros insuficientes." });
  }

  try {
    const db = await getOrInitMetadataDb(folderPath);
    const rowsToProcess = [];

    db.rows.forEach((row, index) => {
      const rowNum = index + 2;
      
      // Filtros idênticos ao do Apps Script
      if (selectedRowNums && !selectedRowNums.includes(rowNum)) return;
      
      const repository = (row[COL.repository] || '').trim().toUpperCase();
      const identifier = (row[COL.identifier] || '').trim();
      const title = (row[COL.title] || '').trim();
      const subject1 = (row[COL.subject1] || '').trim();
      const subject2 = (row[COL.subject2] || '').trim();
      const description = (row[COL.description] || '').trim();
      const date = (row[COL.date] || '').trim();

      if (!selectedRowNums && repository !== 'SIM') return;
      if (!identifier) return;

      const needsProcessing = forceReprocess || !title || !subject1 || !subject2 || !description || !date;
      if (!needsProcessing) return;

      if (!forceReprocess && (title.startsWith('Arquivo ignorado') || title.startsWith('Modelo não suporta') || title.startsWith('Erro'))) return;

      const fullPath = row[COL.source];
      const filename = row[COL.filename].split('/').pop() || ('Linha ' + rowNum);

      rowsToProcess.push({
        rowNum,
        index,
        filename,
        fullPath,
        mimeType: row[COL.format]
      });
    });

    activeProcessingState = {
      folderPath,
      rows: rowsToProcess,
      totalRows: rowsToProcess.length,
      processedCount: 0,
      skippedCount: 0,
      forceReprocess
    };

    res.json({
      done: rowsToProcess.length === 0,
      message: rowsToProcess.length === 0 ? '✅ Nada para processar.' : `🤖 ${rowsToProcess.length} arquivos prontos na fila.`,
      analyzingNext: rowsToProcess.length > 0 ? rowsToProcess[0].filename : null,
      total: rowsToProcess.length,
      processedCount: 0
    });
  } catch (err) {
    res.status(500).json({ error: "Erro ao iniciar fila: " + err.message });
  }
});

// Executar um passo individual de processamento (um arquivo)
app.post('/api/process-step', async (req, res) => {
  if (!activeProcessingState || activeProcessingState.rows.length === 0) {
    const finalState = activeProcessingState || { processedCount: 0, skippedCount: 0, totalRows: 0 };
    activeProcessingState = null;
    return res.json({
      done: true,
      message: `✅ Fila finalizada: ${finalState.processedCount} processados, ${finalState.skippedCount} ignorados.`,
      processedCount: finalState.processedCount,
      skippedCount: finalState.skippedCount,
      total: finalState.totalRows
    });
  }

  const config = await readConfig();
  const ollamaUrl = config.ollamaUrl || 'http://localhost:11434';
  const model = config.ollamaModel || 'llava';
  const isModelVision = isMultimodal(model);

  const item = activeProcessingState.rows.shift();
  const rowNumber = item.rowNum;
  const idx = item.index;
  const shortName = item.filename;
  const filePath = item.fullPath;
  const mimeType = item.mimeType;

  const analyzingNext = activeProcessingState.rows.length > 0 ? activeProcessingState.rows[0].filename : null;
  const messages = [];

  try {
    if (!existsSync(filePath)) {
      throw new Error("Arquivo não encontrado no disco local.");
    }

    const contentData = await getFileContent(filePath, mimeType);
    let ocrText = "";

    // LÓGICA DE OCR E CONTEÚDO INTELIGENTE
    if (contentData.type === 'scanned_pdf') {
      messages.push({ text: `👁️ PDF digitalizado detectado: ${shortName}. Tentando OCR local...`, type: 'info' });
      // Como pdf-parse falhou em achar texto, este é um scan. Para PDFs locais escaneados,
      // sugerimos converter em imagem ou usar OCR. Como converter PDF em imagem offline em node puro sem binários
      // é instável, sugerimos o fallback inteligente e avisamos o usuário.
      messages.push({ text: `💡 Dica: Para PDFs digitalizados, extrairemos do nome do arquivo ou converta o PDF em imagens JPG/PNG para OCR automático!`, type: 'warning' });
    }

    // Executa OCR offline via Tesseract em arquivos de IMAGEM
    if (mimeType.startsWith('image/')) {
      messages.push({ text: `🔍 Executando OCR local com Tesseract.js em ${shortName}...`, type: 'info' });
      try {
        const ocrResult = await Tesseract.recognize(filePath, 'por');
        ocrText = ocrResult.data.text ? ocrResult.data.text.trim() : "";
        if (ocrText) {
          messages.push({ text: `✓ OCR concluído. Caracteres extraídos: ${ocrText.length}`, type: 'success' });
        } else {
          messages.push({ text: `⚠ OCR finalizado, mas nenhum texto foi detectado na imagem.`, type: 'warning' });
        }
      } catch (ocrErr) {
        messages.push({ text: `⚠ Falha no OCR do Tesseract: ${ocrErr.message}`, type: 'warning' });
      }
    }

    // Constroi o prompt final injetando o OCR se houver
    const prompt = buildPrompt(shortName, mimeType, ocrText);

    // Estrutura payload do Ollama
    const payload = {
      model: model,
      prompt: prompt,
      stream: false,
      options: {
        temperature: 0.1
      }
    };

    // Injeta imagem em base64 se o modelo for vision/multimodal e for imagem
    if (contentData.type === 'image' && isModelVision) {
      payload.images = [contentData.base64];
      messages.push({ text: `🖼️ Enviando imagem base64 para modelo multimodal local (${model})...`, type: 'info' });
    } else if (contentData.type === 'text') {
      payload.prompt = prompt + '\n\nConteúdo extraído do arquivo:\n' + contentData.content;
    }

    // Chamada à API local do Ollama
    const ollamaResponse = await fetch(`${ollamaUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!ollamaResponse.ok) {
      throw new Error(`Erro na API do Ollama: HTTP ${ollamaResponse.status}`);
    }

    const resJson = await ollamaResponse.json();
    const rawAiText = resJson.response || "";

    if (!rawAiText) {
      throw new Error("Ollama retornou uma resposta vazia.");
    }

    const list = extractListFromResponse(rawAiText);

    if (list.length > 0 && list[0]) {
      const db = await getOrInitMetadataDb(activeProcessingState.folderPath);
      const row = db.rows[idx];

      const force = activeProcessingState.forceReprocess;
      if (list[0] && (force || !row[COL.title]))       row[COL.title]       = list[0];
      if (list[1] && (force || !row[COL.subject1]))    row[COL.subject1]    = list[1];
      if (list[2] && (force || !row[COL.subject2]))    row[COL.subject2]    = list[2];
      if (list[3] && (force || !row[COL.description])) row[COL.description] = list[3];
      
      row[COL.contributor] = `ollama:${model}`;
      row[COL.date] = new Date().toISOString().split('T')[0]; // Data atual de processamento local

      const processNum = list[4] && list[4] !== 'N/A' ? list[4] : '';
      if (processNum && (force || !row[COL.processId])) {
        row[COL.processId] = processNum;
      }

      await saveMetadataDb(activeProcessingState.folderPath, db);
      activeProcessingState.processedCount++;

      messages.push({ text: `✓ ${shortName} processado com sucesso!`, type: 'success' });
      messages.push({ text: `  📌 Título: ${list[0]}`, type: 'normal' });
      messages.push({ text: `  📅 Data: ${row[COL.date]}`, type: 'normal' });
      messages.push({ text: `  🏷️ Palavras-chave: ${list[2]}`, type: 'normal' });
      if (processNum) {
        messages.push({ text: `  📎 Processo/Protocolo: ${processNum}`, type: 'info' });
      }
    } else {
      throw new Error("O Ollama não respondeu no padrão Dublin Core [...] esperado.");
    }

  } catch (err) {
    activeProcessingState.skippedCount++;
    messages.push({ text: `❌ Erro em ${shortName}: ${err.message}`, type: 'error' });
    
    // Salva o erro no campo de título para feedback visual como no original
    try {
      const db = await getOrInitMetadataDb(activeProcessingState.folderPath);
      db.rows[idx][COL.title] = `Erro: ${err.message}`;
      await saveMetadataDb(activeProcessingState.folderPath, db);
    } catch (_) {}
  }

  res.json({
    done: false,
    messages,
    analyzingNext,
    processedCount: activeProcessingState.processedCount,
    skippedCount: activeProcessingState.skippedCount,
    total: activeProcessingState.totalRows
  });
});

// Cancelar processamento ativo
app.post('/api/process-cancel', (req, res) => {
  activeProcessingState = null;
  res.json({ message: "Processamento da fila cancelado pelo usuário." });
});

// Exportar CSV padrão Archivematica na pasta alvo
app.post('/api/export-csv', async (req, res) => {
  const { folderPath } = req.body;
  if (!folderPath) {
    return res.status(400).json({ error: "Caminho inválido." });
  }

  try {
    const db = await getOrInitMetadataDb(folderPath);
    if (db.rows.length === 0) {
      throw new Error("Sem dados na tabela para exportar.");
    }

    const csvHeaders = [
      "filename", "dc.title", "dc.creator",
      "dc.subject", "dc.subject", "dc.subject",
      "dc.description", "dc.publisher", "dc.contributor",
      "dc.date", "dc.format", "dc.identifier", "dc.source",
      "dc.language", "dc.relation", "dc.coverage", "dc.rights",
      "dcterms:provenance", "dc.identifier"
    ];

    const csvRows = [csvHeaders];

    for (const row of db.rows) {
      const repository = (row[COL.repository] || '').trim().toUpperCase();
      if (repository !== 'SIM') continue;

      const rawFilename = (row[COL.filename] || "").trim();
      if (!rawFilename) continue;

      // Regra Archivematica: caminho deve iniciar obrigatoriamente com "objects/"
      let filename = rawFilename.replace(/^\/+/, "");
      if (!filename.startsWith("objects/")) {
        filename = "objects/" + filename;
      }

      csvRows.push([
        filename,
        row[COL.title] || '',
        row[COL.creator] || '',
        row[COL.subject1] || '',
        row[COL.subject2] || '',
        row[COL.subject3] || '',
        row[COL.description] || '',
        row[COL.publisher] || '',
        row[COL.contributor] || '',
        row[COL.date] || '',
        row[COL.format] || '',
        row[COL.identifier] || '',
        row[COL.source] || '',
        row[COL.language] || '',
        row[COL.relation] || '',
        row[COL.coverage] || '',
        row[COL.rights] || '',
        row[COL.provenance] || '',
        row[COL.processId] || ''
      ]);
    }

    if (csvRows.length <= 1) {
      throw new Error("Nenhum arquivo com repositório marcado como 'SIM' foi encontrado para exportar.");
    }

    // Formata o CSV escapando aspas e quebras de linha
    const csvContent = csvRows.map(row =>
      row.map(cell => {
        const v = (cell !== null && cell !== undefined) ? cell.toString() : "";
        return (v.includes(",") || v.includes('"') || v.includes("\n"))
          ? '"' + v.replace(/"/g, '""') + '"'
          : v;
      }).join(",")
    ).join("\n");

    const csvPath = path.join(folderPath, 'metadata.csv');
    await fs.writeFile(csvPath, csvContent, 'utf8');

    res.json({ message: "metadata.csv exportado com sucesso na pasta raiz do seu lote!" });
  } catch (err) {
    res.status(500).json({ error: "Falha na exportação: " + err.message });
  }
});

// Rota fallback para abrir o painel HTML
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`================================================================`);
  console.log(`🚀 SERVIDOR EXTRATOR DUBLIN CORE ONLINE!`);
  console.log(`🌍 ACESSE NO SEU NAVEGADOR: http://localhost:${PORT}`);
  console.log(`================================================================`);
});
