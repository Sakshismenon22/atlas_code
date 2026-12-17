import "dotenv/config";
import express from "express";
import cors from "cors";
import { port } from "./config/index.js";
import { apiRouter } from "./routes/apiRoutes.js";
import { initializeAgent, shutdownAgent } from "./agents/codeExplorerAgent.js";

export const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL ?? "http://localhost:5173" }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", apiRouter);

const directRun = process.argv[1]?.replace(/\\/g, "/").endsWith("/dist/index.js") ||
  process.argv[1]?.replace(/\\/g, "/").endsWith("/src/index.ts");

const server = directRun ? app.listen(port, async () => {
  console.log(`Backend listening at http://localhost:${port}`);
  try {
    await initializeAgent();
  } catch (error) {
    console.warn(`OpenWorker agent not ready: ${error instanceof Error ? error.message : String(error)}`);
  }
}) : null;

async function shutdown() {
  await shutdownAgent();
  if (server) server.close(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
