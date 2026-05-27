# CLAUDE.md — Extrator Dublin Core Local & Offline

Este arquivo contém as instruções rápidas para desenvolvimento, inicialização e comandos do **Extrator de Metadados Dublin Core Local & Offline**.

---

## 🚀 Comandos Rápidos

### 1. Iniciar o Servidor (Desenvolvimento & Produção)
```bash
npm start
```
O servidor estará acessível no navegador pelo endereço: **`http://localhost:3000`**

### 2. Instalar Dependências
```bash
npm install
```

---

## 🛠️ Tecnologias e Arquitetura

- **Backend**: Node.js v24+, Express, `pdf-parse` (extração de texto PDF), `tesseract.js` (OCR local de imagens).
- **Frontend**: HTML5 semântico, CSS3 (Glassmorphism, HSL colors, Temas Claro/Escuro/Deep Blue) e ES6 Vanilla JavaScript.
- **Banco de Dados**: Local em formato JSON (`metadata.json`) criado dinamicamente na raiz da pasta do lote de arquivos sob análise.
- **IA**: Ollama API Local (`http://localhost:11434/api/generate`).

---

## 📂 Organização das Pastas

- `server.js` — Servidor HTTP Express, APIs locais, scanner de diretório recursivo, extrator PDF, orquestrador Ollama, OCR de imagem e gerador CSV.
- `public/` — Arquivos estáticos do frontend.
  - `index.html` — Estrutura visual, dashboard, logs e tabela.
  - `style.css` — Estilo de alta fidelidade visual (premium glassmorphism).
  - `app.js` — Controle de estados, busca, filtros e sincronização das APIs locais.
