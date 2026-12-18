import { describe, expect, it } from "vitest";
import { repositoryIdFromUrl, safeZipEntryPath, validateGitHubUrl } from "./repositoryService.js";

describe("repository URL validation", () => {
  it("accepts public GitHub URLs", () => {
    expect(validateGitHubUrl("https://github.com/microsoft/vscode.git")).toEqual({
      owner: "microsoft",
      repo: "vscode",
      url: "https://github.com/microsoft/vscode.git",
    });
  });

  it("rejects non-GitHub URLs", () => {
    expect(() => validateGitHubUrl("https://example.com/owner/repo")).toThrow();
  });

  it("rejects URLs with extra path segments", () => {
    expect(() => validateGitHubUrl("https://github.com/owner/repo/tree/main")).toThrow();
  });

  it("creates stable repository identifiers", () => {
    expect(repositoryIdFromUrl("https://github.com/Owner/Repo")).toMatch(/^[a-f0-9]{16}$/);
  });
});

describe("ZIP entry paths", () => {
  it("accepts normal repository-relative paths", () => {
    expect(safeZipEntryPath("src/index.ts")).toBe("src/index.ts");
  });

  it("rejects traversal and absolute paths", () => {
    expect(safeZipEntryPath("../secret.txt")).toBeNull();
    expect(safeZipEntryPath("/tmp/secret.txt")).toBeNull();
    expect(safeZipEntryPath("C:\\temp\\secret.txt")).toBeNull();
  });
});
