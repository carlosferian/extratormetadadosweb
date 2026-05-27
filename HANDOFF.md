# Documento de Handoff — Extrator de Metadados Dublin Core Local & Offline

Este documento apresenta o conceito geral, a arquitetura técnica local, a estrutura do projeto e o guia operacional do **Extrator de Metadados Dublin Core Local & Offline** desenvolvido para o TRE-PR.

---

## 🌟 1. Conceito Geral do Projeto

O **Extrator de Metadados Dublin Core** foi migrado com sucesso de um script dependente do ecossistema Google (Google Apps Script, Google Sheets, Google Drive, Google Gemini API) para uma aplicação **totalmente offline e autônoma** rodando localmente na máquina do usuário.

A ferramenta automatiza o mapeamento, leitura e extração de metadados padrão **Dublin Core** a partir de documentos locais (PDFs nativos, arquivos de texto, mídias e imagens digitalizadas) armazenados no computador. O motor de Inteligência Artificial é fornecido pelo **Ollama** executado localmente. Os dados gerados são preparados e estruturados para integração direta com a preservação de longo prazo do sistema **Archivematica** no Tribunal Regional Eleitoral do Paraná.

---

## 🛠️ 2. Arquitetura do Sistema Local

O sistema adota uma arquitetura cliente-servidor leve executada localmente:

```
extratormetadadosweb/
├── package.json               # Dependências do Node (express, cors, pdf-parse, tesseract.js)
├── server.js                  # Servidor Express (API HTTP local, integração Ollama, OCR e Arquivos)
├── config.json                # Armazenamento das configurações locais da IA
└── public/                    # Frontend da Interface Web
    ├── index.html             # Painel visual moderno (HTML5 semântico)
    ├── style.css              # Design de alta fidelidade visual (premium glassmorphism)
    └── app.js                 # Lógica do cliente, tabela interativa, busca, reatividade e timers
```

### Detalhes de Integração:
- **Backend (Node.js/Express)**: Roda na porta local `3000`. Ele gerencia chamadas de API, faz a leitura direta do sistema de arquivos local (evitando sandbox do navegador), extrai texto de PDFs, e executa OCR em imagens.
- **Frontend (Vanilla HTML5/CSS3/ES6)**: Uma SPA (Single Page Application) elegante que exibe painéis reativos, console de logs estilo terminal, indicadores passo a passo (stepper) e controles completos em lote.
- **Banco de Dados Local (`metadata.json`)**: Gerado automaticamente na raiz de cada pasta de lote selecionada pelo usuário. Funciona como banco de dados em cache, armazenando metadados extraídos e o status de cada arquivo.
- **Archivematica Exporter (`metadata.csv`)**: Exporta apenas os arquivos marcados com "Repositório = SIM" em formato CSV adequado ao Archivematica, salvando o arquivo diretamente na pasta raiz do lote.

---

## 🚀 3. Funcionalidades de Destaque

1. **Varredura Recursiva Local**: Mapeamento instantâneo de subpastas e arquivos locais. Novos arquivos são adicionados ao banco e arquivos removidos são excluídos automaticamente sem afetar o histórico já processado.
2. **Integração Dinâmica ao Ollama**: O servidor se comunica com o endpoint do Ollama local (`/api/tags`) e lista todos os modelos que o usuário possui instalados na máquina em tempo real no painel de seleção.
3. **OCR Local Embutido (Tesseract.js)**: Para arquivos de imagem (PNG, JPG, WebP), o sistema executa OCR local por meio da biblioteca `tesseract.js` antes de mandar o prompt e o texto extraído ao Ollama, permitindo processar imagens digitalizadas offline.
4. **Análise de Imagem Multimodal**: Se o modelo escolhido for multimodal (como o `llava`), o sistema converte a imagem local em base64 e envia dados binários + prompt de uma só vez para análise visual profunda da IA local.
5. **Painel de Log Terminal**: Console preto de logs que detalha de forma rica cada ação executada (leitura de texto, progresso de OCR, estimativas de tokens, etc.).
6. **Controles em Lote e Checkboxes**: Marcadores rápidos de seleção individual/geral para aplicar tags em lote no banco local.

---

## 🧪 4. Roteiro de Testes e Operação

Para rodar e testar o projeto no seu ambiente local, siga a trilha:

### 1. Iniciar o Sistema
Abra o terminal no diretório do projeto e inicialize o servidor Node:
```bash
npm start
```
No navegador, acesse **[http://localhost:3000](http://localhost:3000)**.

### 2. Configurar o Ollama
Certifique-se de que o **Ollama** está ativo em segundo plano.
- No painel lateral, verifique o badge verde de **Ollama Online**.
- Selecione o modelo desejado (ex: `llama3`, `mistral` ou `llava` se for processar imagens).

### 3. Conectar uma Pasta de Teste
- Crie uma pasta teste (ex: `E:\lote_teste`) e adicione alguns arquivos (1 PDF digital, 1 arquivo .txt e 1 imagem digitalizada).
- Digite o caminho na pasta de origem e clique em **⚡ Conectar Pasta**.
- Verifique se a tabela foi populada e se o arquivo `metadata.json` foi gerado na pasta criada.

### 4. Executar Extração Dublin Core
- Marque os checkboxes dos arquivos desejados.
- Clique em **👍 Sim (Lote)** para definir a inclusão no repositório.
- Clique em **🤖 Iniciar Extração de Metadados** e acompanhe o Stepper e o Console de logs.
- Ao finalizar, verifique se a tabela foi atualizada com o título e a data gerados pela IA local.

### 5. Exportar CSV
- Clique em **📥 Exportar CSV (Archivematica)** e verifique se o arquivo `metadata.csv` foi gerado na sua pasta local no formato estruturado correto.

---

## 📋 5. Considerações para Evoluções Futuras
- **Instalação do Ollama**: Caso use outra máquina, o Ollama e os modelos de IA precisam ser instalados localmente.
- **Primeiro OCR**: Na primeira execução do Tesseract.js OCR, a biblioteca faz o download dos pesos do idioma português (`por.traineddata`, ~15MB) automaticamente e os armazena em cache. As execuções seguintes passam a ser 100% offline.
