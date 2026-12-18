import { Router } from "express";
import multer from "multer";
import {
  cloneRepository,
  listProjectFiles,
  pathForRepository,
  repositoryIdFromUrl,
  repositoryPath,
  listRepositories,
  readChatHistory,
  appendChatMessage,
  uploadZipRepository,
} from "../services/repositoryService.js";
import fs from "node:fs/promises";
import { maxRepositorySizeMb, maxSourceFileSizeMb } from "../config/index.js";
import { runCodeQuestion, initializeAgent, shutdownAgent, streamCodeQuestion } from "../agents/codeExplorerAgent.js";

export const apiRouter = Router();
const zipUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxRepositorySizeMb * 1024 * 1024,
    files: 1,
  },
});

apiRouter.post("/repositories/clone", async (req, res) => {
  try {
    const url = typeof req.body?.url === "string" ? req.body.url : "";
    const metadata = await cloneRepository(url);
    res.json(metadata);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Unable to clone repository." });
  }
});

apiRouter.post("/repositories/upload", zipUpload.single("zip"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "A ZIP file is required." });
    const metadata = await uploadZipRepository(req.file.buffer, req.file.originalname);
    res.json(metadata);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Unable to upload project." });
  }
});

apiRouter.get("/repositories", async (_req, res) => {
  try {
    res.json(await listRepositories());
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Unable to list repositories." });
  }
});

apiRouter.get("/repositories/:repositoryId/chat", async (req, res) => {
  try {
    res.json(await readChatHistory(req.params.repositoryId));
  } catch (error) {
    res.status(404).json({ error: error instanceof Error ? error.message : "Chat history not found." });
  }
});

apiRouter.get("/repositories/:repositoryId/files", async (req, res) => {
  try {
    const directory = typeof req.query.directory === "string" ? req.query.directory : "";
    res.json(await listProjectFiles(req.params.repositoryId, directory));
  } catch (error) {
    res.status(404).json({ error: error instanceof Error ? error.message : "Repository not found." });
  }
});

apiRouter.get("/repositories/:repositoryId/files/content", async (req, res) => {
  try {
    const filePath = typeof req.query.path === "string" ? req.query.path : "";
    if (!filePath) return res.status(400).json({ error: "A file path is required." });
    const absolute = await pathForRepository(req.params.repositoryId, filePath);
    const stat = await fs.stat(absolute);
    if (!stat.isFile()) return res.status(400).json({ error: "Requested path is not a file." });
    if (stat.size > maxSourceFileSizeMb * 1024 * 1024) {
      return res.status(413).json({ error: `Source file exceeds the ${maxSourceFileSizeMb} MB limit.` });
    }
    const buffer = await fs.readFile(absolute);
    if (buffer.includes(0)) return res.status(415).json({ error: "Binary files cannot be displayed as source." });
    const lines = buffer.toString("utf8").split(/\r?\n/);
    res.json({ path: filePath, totalLines: lines.length, lines: lines.map((text, index) => ({ number: index + 1, text })) });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Unable to read file." });
  }
});

apiRouter.post("/repositories/:repositoryId/questions", async (req, res) => {
  try {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!question) return res.status(400).json({ error: "A question is required." });
    await repositoryPath(req.params.repositoryId);
    await fs.realpath(repositoryPath(req.params.repositoryId));
    const answer = await runCodeQuestion(req.params.repositoryId, question);
    await appendChatMessage(req.params.repositoryId, { role: "user", text: question });
    await appendChatMessage(req.params.repositoryId, {
      role: "assistant",
      text: answer.finalOutput,
      sources: answer.sources,
    });
    res.json(answer);
  } catch (error) {
    console.error("Code Explorer question failed:", error);
    res.status(500).json({ error: error instanceof Error ? error.message : "Unable to answer question." });
  }
});

apiRouter.post("/repositories/:repositoryId/questions/stream", async (req, res) => {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (!question) return res.status(400).json({ error: "A question is required." });
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  try {
    await appendChatMessage(req.params.repositoryId, { role: "user", text: question });
    const activity: string[] = [];
    const result = await streamCodeQuestion(req.params.repositoryId, question, async (event) => {
      if (event.summary?.type === "tool_started") {
        activity.push(`Using ${String(event.summary.tool).replace("code_explorer.", "").replaceAll("_", " ")}`);
        res.write(`data: ${JSON.stringify({ type: "tool_started", tool: event.summary.tool, qualifiedName: event.summary.qualifiedName, arguments: event.summary.arguments ?? null })}\n\n`);
      } else if (event.summary?.type === "tool_finished") {
        activity.push(`Finished ${String(event.summary.tool).replace("code_explorer.", "").replaceAll("_", " ")}`);
        res.write(`data: ${JSON.stringify({ type: "tool_finished", tool: event.summary.tool, qualifiedName: event.summary.qualifiedName })}\n\n`);
      } else if (event.summary?.type === "reasoning_delta") {
        res.write(`data: ${JSON.stringify({ type: "reasoning_delta", text: event.summary.text, kind: event.summary.kind })}\n\n`);
      } else if (event.summary?.type === "model_attempt_started") {
        res.write(`data: ${JSON.stringify({ type: "model_activity", text: "Model is generating a response" })}\n\n`);
      } else if (event.summary?.type === "model_activity") {
        res.write(`data: ${JSON.stringify({ type: "model_activity", text: `Model activity (${Math.round(event.summary.elapsedMs / 100) / 10}s)` })}\n\n`);
      } else if (event.summary?.type === "model_attempt_finished") {
        res.write(`data: ${JSON.stringify({ type: "model_activity", text: `Model attempt ${event.summary.status}` })}\n\n`);
      } else if (event.summary?.type === "provider_error") {
        res.write(`data: ${JSON.stringify({ type: "provider_error", diagnostic: event.summary.diagnostic })}\n\n`);
      } else if (event.summary?.type === "assistant_delta") {
        res.write(`data: ${JSON.stringify({ type: "assistant_delta", text: event.summary.text })}\n\n`);
      }
    });
    await appendChatMessage(req.params.repositoryId, {
      role: "assistant",
      text: result.finalOutput,
      sources: result.sources,
      activity,
    });
    res.write(`data: ${JSON.stringify({ type: "complete", finalOutput: result.finalOutput, sources: result.sources })}\n\n`);
    res.end();
  } catch (error) {
    res.write(`data: ${JSON.stringify({ type: "error", error: error instanceof Error ? error.message : "Agent failed." })}\n\n`);
    res.end();
  }
});

apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});
