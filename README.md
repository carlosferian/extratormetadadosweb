# Extrator de Metadados Dublin Core Local & Offline — TRE-PR

Ferramenta inteligente, automatizada e **100% offline** baseada em **Node.js** e **Ollama** para extração de metadados padrão **Dublin Core** a partir de arquivos locais, otimizada para fins de preservação digital de longo prazo e integração com o sistema **Archivematica** no Tribunal Regional Eleitoral do Paraná.

---

## 🚀 Funcionalidades Principais

* **Varredura Recursiva Local**: Mapeamento inteligente de pastas e subpastas locais no seu computador.
* **Banco de Dados Local (`metadata.json`)**: Salva o estado da tabela e as respostas da IA diretamente na pasta raiz do lote, permitindo pausar e continuar o processamento a qualquer momento.
* **Integração Dinâmica com Ollama**: Comunica-se dinamicamente com o Ollama local, detectando e listando todos os modelos instalados em tempo real na tela.
* **OCR Local com Tesseract.js**: Processa automaticamente OCR em arquivos de imagem (PNG, JPG, WebP, BMP) localmente de forma offline.
* **Fallback Inteligente de Tamanho**: Para arquivos gigantes ou binários não legíveis, a IA infere metadados de alta qualidade com base no nome rico e estruturado do arquivo.
* **Leitor PDF Embutido**: Extrai texto de PDFs digitais locais em milissegundos de forma offline.
* **Visual Premium Glassmorphism**: Interface luxuosa com suporte a 3 temas (Claro, Escuro e Deep Blue espacial), layouts responsivos de duas colunas, logs de terminal dinâmicos e micro-animações.
* **Exportação Archivematica**: Geração automatizada do arquivo `metadata.csv` na raiz do lote contendo caminhos formatados no padrão esperado pelo Archivematica (`objects/caminho_do_arquivo`).

---

## 🛠️ Como Executar no seu Computador

### 1. Pré-requisitos
* Ter o [Node.js](https://nodejs.org/) instalado na máquina (Versão 20+ recomendada).
* Ter o [Ollama](https://ollama.com/) instalado e rodando em segundo plano.
* Ter pelo menos um modelo instalado no seu Ollama (ex: `llama3`, `mistral`, `gemma` ou `llava` para imagens).

### 2. Inicialização do Servidor
1. Abra o terminal na pasta raiz do projeto clonado.
2. Instale as dependências:
   ```bash
   npm install
   ```
3. Inicie a aplicação local:
   ```bash
   npm start
   ```

### 3. Acessar a Interface
Abra o seu navegador web de preferência e acesse:
**[http://localhost:3000](http://localhost:3000)**

---

## ⚙️ Diretrizes Dublin Core & Archivematica

O sistema mapeia o lote seguindo a conformidade obrigatória do padrão Archivematica (SIP):
- A coluna `filename` sempre será a primeira coluna e conterá o prefixo `objects/` (ex: `objects/Eventos/2024/audiencia.pdf`).
- Mapeamento robusto com 15 elementos básicos Dublin Core e Dublin Core Terms.

---

## 📋 Licença

Este projeto é desenvolvido para o Tribunal Regional Eleitoral do Paraná (TRE-PR). Licenciado sob os termos da licença MIT.
