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
