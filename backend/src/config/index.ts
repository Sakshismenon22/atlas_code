import path from "node:path";
import { fileURLToPath } from "node:url";

export const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const workspaceRoot = path.resolve(
  process.env.REPOSITORY_WORKSPACE
    ? path.resolve(process.cwd(), process.env.REPOSITORY_WORKSPACE)
    : path.join(backendRoot, "workspaces"),
);
export const stateDir = path.resolve(
  process.env.OPENWORKER_STATE_DIR
    ? path.resolve(process.cwd(), process.env.OPENWORKER_STATE_DIR)
    : path.join(backendRoot, ".openworker-state"),
);
export const port = Number(process.env.PORT ?? 3001);
export const cloneTimeoutMs = Number(process.env.CLONE_TIMEOUT_MS ?? 300_000);
export const maxRepositorySizeMb = Number(process.env.MAX_REPOSITORY_SIZE_MB ?? 500);
export const maxSourceFileSizeMb = Number(process.env.MAX_SOURCE_FILE_SIZE_MB ?? 2);
