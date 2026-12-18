import fs from "node:fs/promises";
import path from "node:path";
import type { ApplicationTools, ToolContext, Json } from "@openworkerai/harness-sdk";
import { maxSourceFileSizeMb } from "../config/index.js";
import {
  cloneRepository,
  excludedDirectories,
  listProjectFiles,
  pathForRepository,
  repositoryPath,
  type TreeEntry,
} from "../services/repositoryService.js";

export interface InspectedSource {
  path: string;
  startLine: number;
  endLine: number;
}

export const inspectedSources = new Map<string, Map<string, InspectedSource>>();
export const inspectedSourcesByRepository = new Map<string, Map<string, InspectedSource>>();

function recordSource(context: ToolContext, repositoryId: string, filePath: string, startLine: number, endLine: number) {
  const sources = inspectedSources.get(context.sessionId) ?? new Map<string, InspectedSource>();
  const existing = sources.get(filePath);
  const source = {
    path: filePath,
    startLine: existing ? Math.min(existing.startLine, startLine) : startLine,
    endLine: existing ? Math.max(existing.endLine, endLine) : endLine,
  };
  sources.set(filePath, source);
  inspectedSources.set(context.sessionId, sources);

  const repositorySources = inspectedSourcesByRepository.get(repositoryId) ?? new Map<string, InspectedSource>();
  const existingRepositorySource = repositorySources.get(filePath);
  repositorySources.set(filePath, {
    path: filePath,
    startLine: existingRepositorySource ? Math.min(existingRepositorySource.startLine, startLine) : startLine,
    endLine: existingRepositorySource ? Math.max(existingRepositorySource.endLine, endLine) : endLine,
  });
  inspectedSourcesByRepository.set(repositoryId, repositorySources);
}

function binaryBuffer(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8192);
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) return true;
    if (byte < 9 || (byte > 13 && byte < 32)) suspicious++;
  }
  return sample.length > 0 && suspicious / sample.length > 0.1;
}

async function readSource(repositoryId: string, filePath: string, startLine?: number, endLine?: number) {
  if (typeof filePath !== "string" || filePath.length === 0) throw new Error("A repository-relative file path is required.");
  if (filePath.includes("\0")) throw new Error("Invalid file path.");
  const absolute = await pathForRepository(repositoryId, filePath);
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new Error("Requested path is not a file.");
  if (stat.size > maxSourceFileSizeMb * 1024 * 1024) throw new Error(`Source file exceeds the ${maxSourceFileSizeMb} MB limit.`);
  const buffer = await fs.readFile(absolute);
  if (binaryBuffer(buffer)) throw new Error("Binary files cannot be displayed as source.");
  const text = buffer.toString("utf8");
  const lines = text.split(/\r?\n/);
  const start = Math.max(1, startLine ?? 1);
  const end = Math.min(lines.length, endLine ?? lines.length);
  if (start > end) throw new Error("Invalid line range.");
  const requested = lines.slice(start - 1, end).map((line, index) => ({ number: start + index, text: line }));
  return { path: filePath, totalLines: lines.length, startLine: start, endLine: end, lines: requested };
}

async function allSourceFiles(repositoryId: string): Promise<string[]> {
  const root = await fs.realpath(repositoryPath(repositoryId));
  const found: string[] = [];
  async function visit(directory: string) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!excludedDirectories.has(entry.name)) await visit(path.join(directory, entry.name));
      } else if (entry.isFile()) {
        const absolute = path.join(directory, entry.name);
        const relative = path.relative(root, absolute).split(path.sep).join("/");
        found.push(relative);
      }
    }
  }
  await visit(root);
  return found;
}

export function createCodebaseTools(): ApplicationTools {
  return {
    namespace: "code_explorer",
    tools: {
      clone_repository: {
        description: "Validate and shallow-clone a public GitHub repository into the dedicated workspace.",
        inputSchema: {
          type: "object",
          properties: { repositoryUrl: { type: "string", description: "Public GitHub repository HTTPS URL" } },
          required: ["repositoryUrl"],
          additionalProperties: false,
        },
        execute: async (args) => {
          const repositoryUrl = String(args.repositoryUrl ?? "");
          return JSON.parse(JSON.stringify(await cloneRepository(repositoryUrl))) as Json;
        },
      },
      list_project_files: {
        description: "List files and directories for a cloned repository. Omit directoryPath for the repository root.",
        inputSchema: {
          type: "object",
          properties: {
            repositoryId: { type: "string" },
            directoryPath: { type: "string" },
          },
          required: ["repositoryId"],
          additionalProperties: false,
        },
        execute: async (args) => {
          return JSON.parse(JSON.stringify(
            await listProjectFiles(String(args.repositoryId), args.directoryPath ? String(args.directoryPath) : ""),
          )) as Json;
        },
      },
      read_source_file: {
        description: "Read a repository-relative source file with numbered lines. Rejects binary files and escaping paths.",
        inputSchema: {
          type: "object",
          properties: {
            repositoryId: { type: "string" },
            filePath: { type: "string" },
            startLine: { type: "integer", minimum: 1 },
            endLine: { type: "integer", minimum: 1 },
          },
          required: ["repositoryId", "filePath"],
          additionalProperties: false,
        },
        execute: async (args, context) => {
          const repositoryId = String(args.repositoryId);
          const filePath = String(args.filePath);
          const result = await readSource(
            repositoryId,
            filePath,
            typeof args.startLine === "number" ? args.startLine : undefined,
            typeof args.endLine === "number" ? args.endLine : undefined,
          );
          recordSource(context, repositoryId, filePath, result.startLine, result.endLine);
          return result;
        },
      },
      search_codebase: {
        description: "Search source filenames and text for a case-insensitive query in the cloned repository.",
        inputSchema: {
          type: "object",
          properties: {
            repositoryId: { type: "string" },
            query: { type: "string" },
            limit: { type: "integer", minimum: 1, maximum: 100 },
          },
          required: ["repositoryId", "query"],
          additionalProperties: false,
        },
        execute: async (args) => {
          const repositoryId = String(args.repositoryId);
          const query = String(args.query ?? "").trim();
          const limit = typeof args.limit === "number" ? Math.min(args.limit, 100) : 30;
          if (!query) return { query, matches: [] };
          const matches: Array<{ path: string; line: number; text: string }> = [];
          for (const filePath of await allSourceFiles(repositoryId)) {
            if (matches.length >= limit) break;
            try {
              const result = await readSource(repositoryId, filePath);
              if (filePath.toLowerCase().includes(query.toLowerCase())) {
                matches.push({ path: filePath, line: 1, text: "[filename match]" });
              }
              for (const line of result.lines) {
                if (line.text.toLowerCase().includes(query.toLowerCase())) {
                  matches.push({ path: filePath, line: line.number, text: line.text.trim().slice(0, 300) });
                  if (matches.length >= limit) break;
                }
              }
            } catch {
              continue;
            }
          }
          return { query, matches };
        },
      },
      get_file_metadata: {
        description: "Get safe metadata for a repository-relative file or directory.",
        inputSchema: {
          type: "object",
          properties: { repositoryId: { type: "string" }, filePath: { type: "string" } },
          required: ["repositoryId", "filePath"],
          additionalProperties: false,
        },
        execute: async (args) => {
          const absolute = await pathForRepository(String(args.repositoryId), String(args.filePath));
          const stat = await fs.stat(absolute);
          return {
            path: String(args.filePath),
            type: stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other",
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          };
        },
      },
    },
  };
}
