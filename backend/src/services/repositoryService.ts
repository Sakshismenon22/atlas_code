import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { constants as fsConstants } from "node:fs";
import { spawn } from "node:child_process";
import { workspaceRoot, cloneTimeoutMs, maxRepositorySizeMb } from "../config/index.js";

export const excludedDirectories = new Set([
  ".git", "node_modules", "target", "dist", "build", ".next", "coverage", ".venv", "vendor",
]);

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

export function validateGitHubUrl(input: string): { owner: string; repo: string; url: string } {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    throw new Error("Invalid repository URL.");
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
    throw new Error("Only public HTTPS GitHub repository URLs are supported.");
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length !== 2) throw new Error("Use a repository URL in the form https://github.com/owner/repository.");
  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/, "");
  if (!/^[-A-Za-z0-9_.]+$/.test(owner) || !/^[-A-Za-z0-9_.]+$/.test(repo)) {
    throw new Error("Repository URL contains invalid characters.");
  }
  return { owner, repo, url: `https://github.com/${owner}/${repo}.git` };
}

export function repositoryIdFromUrl(input: string): string {
  const { owner, repo } = validateGitHubUrl(input);
  return crypto.createHash("sha256").update(`${owner}/${repo}`.toLowerCase()).digest("hex").slice(0, 16);
}

export function repositoryPath(id: string): string {
  if (!/^[a-f0-9]{16}$/.test(id)) throw new Error("Invalid repository identifier.");
  return path.resolve(workspaceRoot, id);
}

export async function pathForRepository(id: string, repositoryRelativePath = ""): Promise<string> {
  const root = await fs.realpath(repositoryPath(id)).catch(() => null);
  if (!root) throw new Error("Repository is not cloned.");
  const candidate = path.resolve(root, repositoryRelativePath || ".");
  if (candidate !== root && !candidate.startsWith(root + path.sep)) {
    throw new Error("Path is outside the repository.");
  }
  if (repositoryRelativePath) {
    const real = await fs.realpath(candidate).catch(() => null);
    if (!real) throw new Error("Path does not exist.");
    if (real !== root && !real.startsWith(root + path.sep)) throw new Error("Symbolic link escapes the repository.");
  }
  return candidate;
}

function runGit(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Repository clone timed out."));
    }, cloneTimeoutMs);
    child.stdout.on("data", (chunk) => { stdout += String(chunk); });
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim().split("\n").at(-1) || `Git exited with code ${code}.`));
    });
  });
}

async function directorySize(root: string): Promise<{ bytes: number; fileCount: number }> {
  let bytes = 0;
  let fileCount = 0;
  async function visit(current: string) {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory() && excludedDirectories.has(entry.name)) continue;
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile()) {
        fileCount++;
        const stat = await fs.stat(absolute);
        bytes += stat.size;
      }
    }
  }
  await visit(root);
  return { bytes, fileCount };
}

export async function cloneRepository(input: string): Promise<RepoMetadata> {
  const { owner, repo, url } = validateGitHubUrl(input);
  const repositoryId = crypto.createHash("sha256").update(`${owner}/${repo}`.toLowerCase()).digest("hex").slice(0, 16);
  const destination = repositoryPath(repositoryId);
  await fs.mkdir(workspaceRoot, { recursive: true });

  if (await fs.stat(destination).then(() => true).catch(() => false)) {
    const marker = path.join(destination, ".codebase-explorer.json");
    if (await fs.stat(marker).then(() => true).catch(() => false)) {
      const { bytes, fileCount } = await directorySize(destination);
      return {
        repositoryId,
        name: repo,
        owner,
        url,
        localPath: destination,
        defaultBranch: await getDefaultBranch(destination),
        cloned: false,
        fileCount,
        sizeBytes: bytes,
      };
    }
  }

  await fs.rm(destination, { recursive: true, force: true });
  await fs.mkdir(destination, { recursive: true });
  try {
    await runGit(["clone", "--depth", "1", "--no-tags", url, "."], destination);
  } catch (error) {
    await fs.rm(destination, { recursive: true, force: true });
    throw error;
  }

  const { bytes, fileCount } = await directorySize(destination);
  if (bytes > maxRepositorySizeMb * 1024 * 1024) {
    await fs.rm(destination, { recursive: true, force: true });
    throw new Error(`Repository exceeds the ${maxRepositorySizeMb} MB workspace limit.`);
  }
  const metadata: RepoMetadata = {
    repositoryId,
    name: repo,
    owner,
    url,
    localPath: destination,
    defaultBranch: await getDefaultBranch(destination),
    cloned: true,
    fileCount,
    sizeBytes: bytes,
  };
  await fs.writeFile(path.join(destination, ".codebase-explorer.json"), JSON.stringify(metadata, null, 2));
  return metadata;
}

async function getDefaultBranch(destination: string): Promise<string | null> {
  try {
    return await runGit(["symbolic-ref", "--short", "HEAD"], destination);
  } catch {
    return null;
  }
}

export async function listProjectFiles(repositoryId: string, relativePath = ""): Promise<TreeEntry[]> {
  const root = await fs.realpath(repositoryPath(repositoryId)).catch(() => null);
  if (!root) throw new Error("Repository is not cloned.");
  const target = relativePath ? await pathForRepository(repositoryId, relativePath) : root;
  const entries = await fs.readdir(target, { withFileTypes: true });
  const result: TreeEntry[] = [];
  for (const entry of entries) {
    if (entry.name === ".codebase-explorer.json") continue;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory() && excludedDirectories.has(entry.name)) continue;
    const absolute = path.join(target, entry.name);
    const relative = path.relative(root, absolute).split(path.sep).join("/");
    if (entry.isDirectory()) result.push({ name: entry.name, path: relative, type: "directory" });
    else if (entry.isFile()) result.push({ name: entry.name, path: relative, type: "file" });
  }
  result.sort((a, b) => Number(b.type === "directory") - Number(a.type === "directory") || a.name.localeCompare(b.name));
  return result;
}
