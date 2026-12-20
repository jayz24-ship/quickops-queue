// src/lib/__tests__/ops-queue.test.ts
import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { computeAssignments } from "@/lib/assigner";
import {
  createDatabase,
  createRequest,
  listRequests,
  runAssignments,
} from "@/lib/db";
import { Agent, OpsRequest } from "@/lib/types";
import {
  parseSkillsJson,
  validateCreateRequest,
  validateSeedData,
} from "@/lib/validation";

describe("Assignment engine rules", () => {
  it("assigns seed data deterministically with skill mismatch, capacity limits, and tie-breaking", () => {
    const db = createDatabase(":memory:");
    const summary = runAssignments(db);
    const requests = listRequests(db);
    const byId = new Map(requests.map((r) => [r.id, r]));

    expect(summary.assignedCount).toBe(6);
    expect(summary.unassignedIds).toEqual(["R105", "R106", "R108"]);

    expect(byId.get("R101")?.assignedAgentId).toBe("A2");
    expect(byId.get("R103")?.assignedAgentId).toBe("A3");
    expect(byId.get("R105")?.unassignedReason).toBe("no_matching_skill");
    expect(byId.get("R102")?.assignedAgentId).toBe("A1");
    expect(byId.get("R106")?.unassignedReason).toBe("no_capacity");
    expect(byId.get("R107")?.assignedAgentId).toBe("A1");
    expect(byId.get("R108")?.unassignedReason).toBe("no_capacity");
    expect(byId.get("R104")?.assignedAgentId).toBe("A2");
    expect(byId.get("R109")?.assignedAgentId).toBe("A2");

    db.close();
  });

  it("prioritizes lower priority number over earlier createdAt", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacityPoints: 2 },
    ];
    const requests: OpsRequest[] = [
      {
        id: "R101",
        title: "Older medium priority",
        priority: 2,
        createdAt: "2026-11-10T08:00:00.000Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
      {
        id: "R102",
        title: "Newer high priority",
        priority: 1,
        createdAt: "2026-11-10T10:00:00.000Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = computeAssignments(agents, requests);
    const byId = new Map(result.updates.map((u) => [u.id, u]));

    expect(byId.get("R102")?.assignedAgentId).toBe("A1");
    expect(byId.get("R101")?.assignedAgentId).toBeNull();
    expect(byId.get("R101")?.unassignedReason).toBe("no_capacity");
  });

  it("breaks equal priority and createdAt ties using numeric-aware request ID order (R101 before R1000)", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacityPoints: 2 },
    ];
    const requests: OpsRequest[] = [
      {
        id: "R1000",
        title: "Higher numeric ID",
        priority: 1,
        createdAt: "2026-11-10T09:00:00.000Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
      {
        id: "R101",
        title: "Lower numeric ID",
        priority: 1,
        createdAt: "2026-11-10T09:00:00Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = computeAssignments(agents, requests);
    const byId = new Map(result.updates.map((u) => [u.id, u]));

    expect(byId.get("R101")?.assignedAgentId).toBe("A1");
    expect(byId.get("R1000")?.assignedAgentId).toBeNull();
    expect(byId.get("R1000")?.unassignedReason).toBe("no_capacity");
  });

  it("deducts capacity already consumed by pre-assigned requests at the pure-function level", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacityPoints: 4 },
      { id: "A2", name: "Dev", skills: ["api"], capacityPoints: 3 },
    ];
    const requests: OpsRequest[] = [
      {
        id: "R100",
        title: "Already assigned to A1",
        priority: 2,
        createdAt: "2026-11-10T08:00:00.000Z",
        skill: "api",
        effortPoints: 3,
        assignedAgentId: "A1",
        unassignedReason: null,
      },
      {
        id: "R101",
        title: "Needs 2 pts",
        priority: 1,
        createdAt: "2026-11-10T09:00:00.000Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
      {
        id: "R102",
        title: "Needs 2 more pts",
        priority: 1,
        createdAt: "2026-11-10T09:05:00.000Z",
        skill: "api",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = computeAssignments(agents, requests);
    const byId = new Map(result.updates.map((u) => [u.id, u]));

    expect(byId.has("R100")).toBe(false);
    expect(byId.get("R101")?.assignedAgentId).toBe("A2");
    expect(byId.get("R102")?.assignedAgentId).toBeNull();
    expect(byId.get("R102")?.unassignedReason).toBe("no_capacity");
  });

  it("records no_matching_skill when no agent has the required skill", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacityPoints: 5 },
    ];
    const requests: OpsRequest[] = [
      {
        id: "R1",
        title: "Security audit",
        priority: 1,
        createdAt: "2026-11-10T09:00:00.000Z",
        skill: "security",
        effortPoints: 1,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = computeAssignments(agents, requests);
    expect(result.summary.assignedCount).toBe(0);
    expect(result.updates[0].unassignedReason).toBe("no_matching_skill");
  });

  it("records no_capacity when skill matches but remaining capacity is insufficient", () => {
    const agents: Agent[] = [
      { id: "A1", name: "Anika", skills: ["api"], capacityPoints: 2 },
    ];
    const requests: OpsRequest[] = [
      {
        id: "R1",
        title: "Heavy API migration",
        priority: 1,
        createdAt: "2026-11-10T09:00:00.000Z",
        skill: "api",
        effortPoints: 3,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = computeAssignments(agents, requests);
    expect(result.summary.assignedCount).toBe(0);
    expect(result.updates[0].unassignedReason).toBe("no_capacity");
  });

  it("breaks equal remaining capacity ties by lowest numeric-aware agent ID", () => {
    const agents: Agent[] = [
      { id: "A10", name: "Ten", skills: ["data"], capacityPoints: 4 },
      { id: "A2", name: "Two", skills: ["data"], capacityPoints: 4 },
    ];
    const requests: OpsRequest[] = [
      {
        id: "R1",
        title: "Fix pipeline",
        priority: 1,
        createdAt: "2026-11-10T09:00:00.000Z",
        skill: "data",
        effortPoints: 2,
        assignedAgentId: null,
        unassignedReason: null,
      },
    ];

    const result = computeAssignments(agents, requests);
    expect(result.updates[0].assignedAgentId).toBe("A2");
  });

  it("is idempotent on a second run with no new requests and never changes existing assignments", () => {
    const db = createDatabase(":memory:");

    const firstRun = runAssignments(db);
    const snapshotAfterFirst = listRequests(db);

    const secondRun = runAssignments(db);
    const snapshotAfterSecond = listRequests(db);

    expect(firstRun.assignedCount).toBe(6);
    expect(secondRun.assignedCount).toBe(0);
    expect(secondRun.unassignedIds).toEqual(firstRun.unassignedIds);
    expect(snapshotAfterSecond).toEqual(snapshotAfterFirst);

    const added = createRequest(db, {
      title: "Urgent UI hotfix",
      priority: 1,
      skill: "ui",
      effortPoints: 1,
    });
    const thirdRun = runAssignments(db);
    const afterThird = new Map(listRequests(db).map((r) => [r.id, r]));

    expect(thirdRun.assignedCount).toBe(1);
    expect(afterThird.get(added.id)?.assignedAgentId).toBe("A3");
    for (const prev of snapshotAfterFirst) {
      if (prev.assignedAgentId !== null) {
        expect(afterThird.get(prev.id)?.assignedAgentId).toBe(
          prev.assignedAgentId
        );
      }
    }

    db.close();
  });
});

describe("Input, skills, and seed validation", () => {
  it("accepts valid input and trims title", () => {
    const res = validateCreateRequest({
      title: "  Fix login timeout  ",
      priority: 1,
      skill: "api",
      effortPoints: 3,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.title).toBe("Fix login timeout");
    }
  });

  it("counts title length by Unicode code points rather than UTF-16 code units", () => {
    const surrogateChar = "\u{20000}";

    const twoCodePoints = validateCreateRequest({
      title: `${surrogateChar}a`,
      priority: 1,
      skill: "api",
      effortPoints: 1,
    });
    expect(twoCodePoints.ok).toBe(false);

    const exactMax = validateCreateRequest({
      title: surrogateChar.repeat(120),
      priority: 1,
      skill: "api",
      effortPoints: 1,
    });
    expect(exactMax.ok).toBe(true);

    const overMax = validateCreateRequest({
      title: surrogateChar.repeat(121),
      priority: 1,
      skill: "api",
      effortPoints: 1,
    });
    expect(overMax.ok).toBe(false);
  });

  it("rejects out-of-range fields and invalid types", () => {
    const res = validateCreateRequest({
      title: "Hi",
      priority: 4,
      skill: "devops",
      effortPoints: 6,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.title).toBeDefined();
      expect(res.errors.priority).toBeDefined();
      expect(res.errors.skill).toBeDefined();
      expect(res.errors.effortPoints).toBeDefined();
    }
  });

  it("rejects corrupted skills JSON and invalid seed payloads", () => {
    expect(() => parseSkillsJson("not-json", "A1")).toThrow(/Corrupted skills/);
    expect(() => parseSkillsJson('["unknown"]', "A1")).toThrow(
      /Invalid skills/
    );
    expect(() => validateSeedData({ agents: "bad", requests: [] })).toThrow(
      /must contain 'agents' and 'requests'/
    );
  });
});

describe("SQLite persistence, dynamic ID fallback & timestamp normalization", () => {
  it("derives next request ID dynamically from existing rows when meta counter is missing", () => {
    const db = createDatabase(":memory:");
    db.prepare("DELETE FROM meta WHERE key = 'next_request_num'").run();

    const created = createRequest(db, {
      title: "Fallback ID check",
      priority: 2,
      skill: "api",
      effortPoints: 1,
    });

    expect(created.id).toBe("R110");
    db.close();
  });

  it("retains new requests and assignments across DB reopen and normalizes timestamps", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "quickops-"));
    const dbPath = path.join(tmpDir, "test.db");

    try {
      const db1 = createDatabase(dbPath);
      const created = createRequest(db1, {
        title: "Verify restart persistence",
        priority: 1,
        skill: "ui",
        effortPoints: 1,
      });
      runAssignments(db1);
      db1.close();

      const db2 = createDatabase(dbPath);
      const requests = listRequests(db2);
      const found = requests.find((r) => r.id === created.id);

      expect(requests.length).toBe(10);
      expect(found?.assignedAgentId).not.toBeNull();
      for (const req of requests) {
        expect(req.createdAt).toMatch(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
        );
      }
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});