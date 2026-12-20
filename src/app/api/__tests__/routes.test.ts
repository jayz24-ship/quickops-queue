// src/app/api/__tests__/routes.test.ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as runAssignmentsRoute } from "@/app/api/assignments/run/route";
import { GET as getQueueRoute } from "@/app/api/queue/route";
import { POST as createRequestRoute } from "@/app/api/requests/route";
import {
  createDatabase,
  resetDbForTesting,
  setDbForTesting,
} from "@/lib/db";

describe("API Route Handlers", () => {
  beforeEach(() => {
    setDbForTesting(createDatabase(":memory:"));
  });

  afterEach(() => {
    resetDbForTesting();
  });

  it("GET /api/queue returns seeded agents with capacity and 9 requests", async () => {
    const res = await getQueueRoute();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.agents).toHaveLength(3);
    expect(data.requests).toHaveLength(9);
    expect(data.agents[0].remainingCapacity).toBe(data.agents[0].capacityPoints);
  });

  it("POST /api/requests returns 400 on malformed JSON", async () => {
    const req = new Request("http://localhost:3000/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{ not valid json",
    });

    const res = await createRequestRoute(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toMatch(/Malformed JSON/i);
  });

  it("POST /api/requests returns 400 with fieldErrors on invalid fields", async () => {
    const req = new Request("http://localhost:3000/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "No",
        priority: 9,
        skill: "blockchain",
        effortPoints: 2.5,
      }),
    });

    const res = await createRequestRoute(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.fieldErrors.title).toBeDefined();
    expect(data.fieldErrors.priority).toBeDefined();
    expect(data.fieldErrors.skill).toBeDefined();
    expect(data.fieldErrors.effortPoints).toBeDefined();
  });

  it("POST /api/requests returns 400 when body is a JSON array instead of object", async () => {
    const req = new Request("http://localhost:3000/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([]),
    });

    const res = await createRequestRoute(req);
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.fieldErrors._form).toBeDefined();
  });

  it("POST /api/requests creates a request with 201 and server-generated ID/createdAt", async () => {
    const req = new Request("http://localhost:3000/api/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Add webhook signature verification",
        priority: 1,
        skill: "api",
        effortPoints: 2,
      }),
    });

    const res = await createRequestRoute(req);
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.request.id).toBe("R110");
    expect(data.request.assignedAgentId).toBeNull();
    expect(data.request.unassignedReason).toBeNull();
    expect(Number.isNaN(Date.parse(data.request.createdAt))).toBe(false);
  });

  it("POST /api/assignments/run assigns deterministically and is idempotent on rerun", async () => {
    const firstRes = await runAssignmentsRoute();
    const firstData = await firstRes.json();

    expect(firstRes.status).toBe(200);
    expect(firstData.assignedCount).toBe(6);
    expect(firstData.unassignedIds).toEqual(["R105", "R106", "R108"]);

    const secondRes = await runAssignmentsRoute();
    const secondData = await secondRes.json();

    expect(secondRes.status).toBe(200);
    expect(secondData.assignedCount).toBe(0);
    expect(secondData.unassignedIds).toEqual(["R105", "R106", "R108"]);
  });
});