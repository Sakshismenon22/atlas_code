const API_BASE = "/api";

export interface RepoMetadata {
  repositoryId: string;
  name: string;
  owner: string;
  url: string;
  localPath: string;
  defaultBranch: string | null;
  cloned: boolean;
  fileCount: number;
  sizeBytes: number;
  sourceType?: "github" | "zip";
  originalFileName?: string;
}

export interface TreeEntry {
  name: string;
  path: string;
  type: "file" | "directory";
  children?: TreeEntry[];
}

export interface SourceLine {
  number: number;
  text: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  sources?: Array<{ path: string; startLine: number; endLine: number }>;
  activity?: string[];
}

export async function listRepositories(): Promise<RepoMetadata[]> {
  const response = await fetch(`${API_BASE}/repositories`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to list repositories.");
  return data;
}

export async function readChatHistory(repositoryId: string): Promise<ChatMessage[]> {
  const response = await fetch(`${API_BASE}/repositories/${repositoryId}/chat`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to load chat history.");
  return data;
}

export async function cloneRepository(url: string): Promise<RepoMetadata> {
  const response = await fetch(`${API_BASE}/repositories/clone`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to clone repository.");
  return data;
}

export async function uploadZipRepository(file: File): Promise<RepoMetadata> {
  const form = new FormData();
  form.append("zip", file);
  const response = await fetch(`${API_BASE}/repositories/upload`, {
    method: "POST",
    body: form,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to upload project.");
  return data;
}

export async function listFiles(repositoryId: string, directory = ""): Promise<TreeEntry[]> {
  const query = directory ? `?directory=${encodeURIComponent(directory)}` : "";
  const response = await fetch(`${API_BASE}/repositories/${repositoryId}/files${query}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to list files.");
  return data;
}

export async function readFile(repositoryId: string, filePath: string) {
  const response = await fetch(
    `${API_BASE}/repositories/${repositoryId}/files/content?path=${encodeURIComponent(filePath)}`,
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to read file.");
  return data as { path: string; totalLines: number; lines: SourceLine[] };
}
