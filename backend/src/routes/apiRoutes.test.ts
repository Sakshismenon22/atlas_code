import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../index.js";

describe("API routes", () => {
  it("reports health", async () => {
    const response = await request(app).get("/api/health");
    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  it("rejects invalid clone URLs", async () => {
    const response = await request(app).post("/api/repositories/clone").send({ url: "https://example.com/a/b" });
    expect(response.status).toBe(400);
    expect(response.body.error).toBeTruthy();
  });

  it("rejects empty questions", async () => {
    const response = await request(app)
      .post("/api/repositories/0000000000000000/questions")
      .send({ question: " " });
    expect(response.status).toBe(400);
  });

  it("rejects empty ZIP uploads", async () => {
    const response = await request(app).post("/api/repositories/upload");
    expect(response.status).toBe(400);
  });
});
