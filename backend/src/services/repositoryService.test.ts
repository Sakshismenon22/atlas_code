import { describe, expect, it } from "vitest";
import { repositoryIdFromUrl, validateGitHubUrl } from "./repositoryService.js";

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
