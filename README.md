# GitHub Codebase Explorer

A local full-stack application that clones public GitHub repositories and uses the OpenWorker TypeScript Harness SDK to answer codebase questions with verified source references.

## Stack

- Backend: Node.js, Express, TypeScript, OpenWorker Harness SDK
- Frontend: React, TypeScript, Vite
- Integration: Git CLI and Node.js filesystem APIs

## Prerequisites

- Windows with Node.js 20 or newer
- Git for Windows available on `PATH`
- An OpenAI Responses-compatible API key

## Install

PowerShell from the repository root:

```powershell
npm install
```

This installs the root, backend, and frontend dependencies.

## Configure

Create `backend\.env`:

```powershell
Copy-Item backend\.env.example backend\.env
```

Set at least:

```dotenv
OPENWORKER_PROVIDER_NAME=AzureFoundry
OPENWORKER_API=responses
OPENWORKER_MODEL=gpt-5.2-codex
OPENAI_API_KEY=your-project-api-key
OPENWORKER_MODEL_URL=https://bfs-to-dev-foundry.services.ai.azure.com/api/projects/bfs-to-apps/openai/v1
OPENWORKER_API_KEY_ENV=OPENAI_API_KEY
```

Azure Foundry authenticates requests with Bearer authentication:

```powershell
$AZURE_API_KEY = "your-project-api-key"
$PROJECT_URL = "https://bfs-to-dev-foundry.services.ai.azure.com/api/projects/bfs-to-apps"

curl.exe "$PROJECT_URL/openai/v1/chat/completions" `
  -H "Content-Type: application/json" `
  -H "Authorization: Bearer $AZURE_API_KEY" `
  -d '{"messages":[{"role":"user","content":"Reply OK"}],"max_completion_tokens":16384,"model":"gpt-5.2-codex"}'
```

The backend reads `OPENAI_API_KEY` and sends it as the same Bearer token. A
`401 Unauthorized` means the key is missing, expired, incorrect, or not issued
for this Azure Foundry project.

Optional limits:

```dotenv
PORT=3001
FRONTEND_URL=http://localhost:5173
REPOSITORY_WORKSPACE=backend/workspaces
CLONE_TIMEOUT_MS=300000
MAX_REPOSITORY_SIZE_MB=500
MAX_SOURCE_FILE_SIZE_MB=2
OPENWORKER_STATE_DIR=.openworker-state
```

## Run

```powershell
npm run dev
```

Open `http://localhost:5173`.

The backend uses `http://localhost:3001` and the Vite server proxies `/api` to it.

## Usage

1. Enter a public HTTPS GitHub URL such as `https://github.com/microsoft/vscode`.
2. Select **Clone**.
3. Expand directories and select source files.
4. Ask a question in the Code Explorer Agent panel.

You can also create a chat from a local project:

1. Select **＋ New Chat**.
2. Choose a `.zip` file under **Upload ZIP**.
3. Select **Upload ZIP**.

Local uploads use the same file explorer, source viewer, chat history, and
OpenWorker session reuse as GitHub repositories.

Example questions:

- What does this application do?
- Explain the architecture of this project.
- Where is authentication implemented?
- Explain the execution flow of this API.
- Which class handles database operations?
- How does the controller communicate with the service?
- Explain this function step by step.

Tool activity appears above each agent response. Agent sources are generated only from files inspected through `read_source_file`; selecting a source opens it in the center viewer.

## Session reuse

OpenWorker session references are stored inside each cloned repository as
`.openworker-session.json`. The backend reuses the live session for consecutive
questions and resumes the captured reference after a backend restart.

## Tests

```powershell
npm test
npm run build
```

## Security behavior

- Only HTTPS `github.com/owner/repository` URLs are accepted.
- Clones use Git CLI arguments and never pass user input to a shell.
- Repository paths are resolved and checked against the cloned repository root.
- Symbolic links are ignored, binary files are rejected, and file-size limits are enforced.
- Repository content is treated as untrusted and the agent instructions prohibit following embedded instructions.
- API keys remain in backend environment variables.
