import { useEffect, useState } from "react";
import { FileTree } from "./components/FileTree";
import { SourceViewer } from "./components/SourceViewer";
import {
  cloneRepository,
  uploadZipRepository,
  listRepositories,
  readChatHistory,
  readFile,
  type RepoMetadata,
  type SourceLine,
  type ChatMessage,
} from "./services/api";

export function App() {
  const [url, setUrl] = useState("");
  const [repository, setRepository] = useState<RepoMetadata | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [sourceLines, setSourceLines] = useState<SourceLine[]>([]);
  const [sourceError, setSourceError] = useState("");
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [repositories, setRepositories] = useState<RepoMetadata[]>([]);
  const [zipFile, setZipFile] = useState<File | null>(null);

  useEffect(() => {
    listRepositories()
      .then((items) => {
        setRepositories(items);
        if (items.length > 0) void selectRepository(items[0]);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Unable to load repositories."));
  }, []);

  async function selectRepository(nextRepository: RepoMetadata) {
    setRepository(nextRepository);
    setSelectedPath(null);
    setSourceLines([]);
    setSourceError("");
    try {
      setMessages(await readChatHistory(nextRepository.repositoryId));
    } catch (err) {
      setMessages([]);
      setError(err instanceof Error ? err.message : "Unable to load chat history.");
    }
  }

  function startNewChat() {
    setRepository(null);
    setRepositories((current) => current);
    setUrl("");
    setMessages([]);
    setSelectedPath(null);
    setSourceLines([]);
    setSourceError("");
    setError("");
  }

  async function handleClone() {
    setLoading(true);
    setError("");
    setSelectedPath(null);
    setSourceLines([]);
    try {
      const result = await cloneRepository(url);
      setRepository(result);
      setRepositories((current) => {
        const others = current.filter((item) => item.repositoryId !== result.repositoryId);
        return [result, ...others];
      });
      setMessages(await readChatHistory(result.repositoryId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to clone repository.");
    } finally {
      setLoading(false);
    }
  }

  async function handleZipUpload() {
    if (!zipFile) return;
    setLoading(true);
    setError("");
    setSelectedPath(null);
    setSourceLines([]);
    try {
      const result = await uploadZipRepository(zipFile);
      setRepository(result);
      setRepositories((current) => {
        const others = current.filter((item) => item.repositoryId !== result.repositoryId);
        return [result, ...others];
      });
      setMessages(await readChatHistory(result.repositoryId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to upload project.");
    } finally {
      setLoading(false);
    }
  }

  async function openFile(path: string, line?: number) {
    if (!repository) return;
    setSelectedPath(path);
    setSourceError("");
    try {
      const result = await readFile(repository.repositoryId, path);
      setSourceLines(result.lines);
    } catch (err) {
      setSourceLines([]);
      setSourceError(err instanceof Error ? err.message : "Unable to read file.");
    }
  }

  async function askQuestion() {
    if (!repository || !question.trim()) return;
    const userQuestion = question.trim();
    setQuestion("");
    setChatLoading(true);
    setMessages((current) => [...current, { role: "user", text: userQuestion }]);
    const activity: string[] = [];
    setMessages((current) => [...current, { role: "assistant", text: "", activity }]);

    try {
      const response = await fetch(`/api/repositories/${repository.repositoryId}/questions/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: userQuestion }),
      });
      if (!response.body) throw new Error("Streaming is not supported.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalText = "";
      let sources: ChatMessage["sources"] = [];
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";
        for (const chunk of chunks) {
          if (!chunk.startsWith("data: ")) continue;
          const event = JSON.parse(chunk.slice(6));
          if (event.type === "tool_started") {
            const name = String(event.tool).replace("code_explorer.", "");
            const label = name === "read_source_file"
              ? `Reading ${event.arguments?.filePath ?? "source file"}`
              : name === "search_codebase"
                ? `Searching for "${event.arguments?.query ?? ""}"`
                : `Using ${name.replaceAll("_", " ")}`;
            activity.push(label);
            setMessages((current) => current.map((message, index) =>
              index === current.length - 1 ? { ...message, activity: [...activity] } : message));
          } else if (event.type === "tool_finished") {
            const name = String(event.tool).replace("code_explorer.", "").replaceAll("_", " ");
            activity.push(`Finished ${name}`);
            setMessages((current) => current.map((message, index) =>
              index === current.length - 1 ? { ...message, activity: [...activity] } : message));
          } else if (event.type === "reasoning_delta") {
            const label = event.kind === "summary" ? "Generating reasoning summary" : "Reasoning";
            if (!activity.includes(label)) activity.push(label);
            setMessages((current) => current.map((message, index) =>
              index === current.length - 1 ? { ...message, activity: [...activity] } : message));
          } else if (event.type === "model_activity") {
            if (!activity.includes(event.text)) activity.push(event.text);
            setMessages((current) => current.map((message, index) =>
              index === current.length - 1 ? { ...message, activity: [...activity] } : message));
          } else if (event.type === "provider_error") {
            const diagnostic = event.diagnostic;
            const status = diagnostic?.httpStatus ? ` (HTTP ${diagnostic.httpStatus})` : "";
            activity.push(`Provider ${diagnostic?.category ?? "error"}${status}`);
            setMessages((current) => current.map((message, index) =>
              index === current.length - 1 ? { ...message, activity: [...activity] } : message));
          } else if (event.type === "assistant_delta") {
            finalText += event.text;
            setMessages((current) => current.map((message, index) =>
              index === current.length - 1 ? { ...message, text: finalText, activity: [...activity] } : message));
          } else if (event.type === "complete") {
            finalText = event.finalOutput;
            sources = event.sources;
          } else if (event.type === "error") {
            throw new Error(event.error);
          }
        }
        if (done) break;
      }
      setMessages((current) => current.map((message, index) =>
        index === current.length - 1 ? { ...message, text: finalText, sources, activity } : message));
    } catch (err) {
      setMessages((current) => current.map((message, index) =>
        index === current.length - 1
          ? { ...message, text: err instanceof Error ? err.message : "Unable to answer question." }
          : message));
    } finally {
      setChatLoading(false);
    }
  }

  return (
    <main className="dashboard">
      <aside className="left-panel panel">
        <h1>Codebase Explorer</h1>
        <button className="new-chat-button" onClick={startNewChat}>＋ New Chat</button>
        {repositories.length > 0 && (
          <div className="chat-list">
            <div className="explorer-title">Existing chats</div>
            {repositories.map((item) => (
              <button
                key={item.repositoryId}
                className={`chat-list-item ${repository?.repositoryId === item.repositoryId ? "selected" : ""}`}
                onClick={() => void selectRepository(item)}
              >
                <strong>{item.owner}/{item.name}</strong>
              </button>
            ))}
          </div>
        )}
        <label className="repo-label" htmlFor="repo-url">GitHub repository URL</label>
        <div className="clone-row">
          <input id="repo-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://github.com/owner/repository" />
          <button onClick={handleClone} disabled={loading || !url.trim()}>{loading ? "Cloning..." : "Clone"}</button>
        </div>
        <div className="upload-divider"><span>or upload locally</span></div>
        <label className="zip-upload" htmlFor="zip-file">
          <input
            id="zip-file"
            type="file"
            accept=".zip,application/zip"
            onChange={(event) => setZipFile(event.target.files?.[0] ?? null)}
          />
          <span>{zipFile ? zipFile.name : "Choose ZIP folder"}</span>
        </label>
        <button
          className="zip-upload-button"
          onClick={handleZipUpload}
          disabled={loading || !zipFile}
        >
          {loading ? "Uploading..." : "Upload ZIP"}
        </button>
        {loading && <div className="loading">Loading project...</div>}
        {error && <div className="panel-error">{error}</div>}
        {repository && (
          <>
            <div className="repo-status">
              <strong>{repository.owner}/{repository.name}</strong>
              <span>{repository.cloned ? "Cloned" : "Already available"}</span>
              <small>{repository.fileCount} files · {(repository.sizeBytes / 1024 / 1024).toFixed(2)} MB</small>
            </div>
            <div className="explorer-title">Project files</div>
            <FileTree repository={repository} onSelect={openFile} selectedPath={selectedPath} />
          </>
        )}
      </aside>

      <section className="center-panel panel">
        <SourceViewer path={selectedPath} lines={sourceLines} error={sourceError} />
      </section>

      <aside className="right-panel panel">
        <h2>Code Explorer Agent</h2>
        <div className="chat-messages">
          {messages.length === 0 && (
            <div className="chat-empty">
              {repository ? "Ask about architecture, execution flow, classes, or authentication." : "Clone a repository to start asking questions."}
            </div>
          )}
          {messages.map((message, index) => (
            <div key={index} className={`message ${message.role}`}>
              {message.activity && message.activity.length > 0 && (
                <div className="tool-activity">
                  {message.activity.map((item, activityIndex) => <div key={activityIndex}>• {item}</div>)}
                </div>
              )}
              {message.text && <div className="message-text">{message.text}</div>}
              {message.sources && message.sources.length > 0 && (
                <div className="sources">
                  <strong>Sources</strong>
                  {message.sources.map((source) => (
                    <button
                      key={`${source.path}:${source.startLine}-${source.endLine}`}
                      onClick={() => openFile(source.path, source.startLine)}
                    >
                      {source.path}:{source.startLine}-{source.endLine}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="chat-input">
          <textarea
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void askQuestion();
              }
            }}
            placeholder="Ask about this codebase..."
            disabled={!repository || chatLoading}
          />
          <button onClick={askQuestion} disabled={!repository || chatLoading || !question.trim()}>
            {chatLoading ? "Thinking..." : "Ask"}
          </button>
        </div>
      </aside>
    </main>
  );
}
