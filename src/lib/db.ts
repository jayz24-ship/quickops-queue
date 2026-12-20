import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { computeAssignments } from "./assigner";
import {
  Agent,
  AgentWithCapacity,
  AssignmentRunSummary,
  compareIdsAsc,
  compareRequestsAsc,
  CreateRequestInput,
  OpsRequest,
  Priority,
  Skill,
  UnassignedReason,
} from "./types";
import { parseSkillsJson, validateSeedData } from "./validation";

interface AgentRow {
  id: string;
  name: string;
  skills: string;
  capacity_points: number;
}

interface RequestRow {
  id: string;
  title: string;
  priority: Priority;
  created_at: string;
  skill: Skill;
  effort_points: number;
  assigned_agent_id: string | null;
  unassigned_reason: UnassignedReason | null;
}

const DEFAULT_DB_PATH = path.join(process.cwd(), "data", "quickops.db");
const DEFAULT_SEED_PATH = path.join(process.cwd(), "data", "seed.json");

function computeMaxRequestNum(db: Database.Database): number {
  const rows = db.prepare("SELECT id FROM requests").all() as Array<{
    id: string;
  }>;

  let maxNum = 0;
  for (const row of rows) {
    const match = /^R(\d+)$/.exec(row.id);
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return maxNum;
}

export function createDatabase(
  dbPath: string = DEFAULT_DB_PATH,
  seedPath: string = DEFAULT_SEED_PATH
): Database.Database {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("foreign_keys = ON");
  if (dbPath !== ":memory:") {
    db.pragma("journal_mode = WAL");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      skills TEXT NOT NULL,
      capacity_points INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      priority INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      skill TEXT NOT NULL,
      effort_points INTEGER NOT NULL,
      assigned_agent_id TEXT NULL REFERENCES agents(id),
      unassigned_reason TEXT NULL
    );
  `);

  seedIfNeeded(db, seedPath);
  return db;
}

function seedIfNeeded(db: Database.Database, seedPath: string): void {
  const alreadySeeded = db
    .prepare("SELECT value FROM meta WHERE key = 'seeded'")
    .get() as { value: string } | undefined;

  if (alreadySeeded?.value === "1") {
    return;
  }

  const rawText = fs.readFileSync(seedPath, "utf-8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new Error(`Seed file at "${seedPath}" contains malformed JSON.`);
  }

  const seed = validateSeedData(parsedJson);

  const insertAgent = db.prepare(`
    INSERT INTO agents (id, name, skills, capacity_points)
    VALUES (?, ?, ?, ?)
  `);

  const insertRequest = db.prepare(`
    INSERT INTO requests (
      id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason
    )
    VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)
  `);

  const upsertMeta = db.prepare(`
    INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)
  `);

  const seedTx = db.transaction(() => {
    for (const agent of seed.agents) {
      insertAgent.run(
        agent.id,
        agent.name,
        JSON.stringify(agent.skills),
        agent.capacityPoints
      );
    }

    for (const req of seed.requests) {
      insertRequest.run(
        req.id,
        req.title,
        req.priority,
        req.createdAt,
        req.skill,
        req.effortPoints
      );
    }

    const maxNum = computeMaxRequestNum(db);
    upsertMeta.run("next_request_num", String(maxNum + 1));
    upsertMeta.run("seeded", "1");
  });

  seedTx();
}

const globalForDb = globalThis as unknown as {
  quickopsDb?: Database.Database;
};

export function getDb(): Database.Database {
  if (!globalForDb.quickopsDb) {
    globalForDb.quickopsDb = createDatabase();
  }
  return globalForDb.quickopsDb;
}

export function setDbForTesting(db: Database.Database): void {
  globalForDb.quickopsDb = db;
}

export function resetDbForTesting(): void {
  if (globalForDb.quickopsDb) {
    globalForDb.quickopsDb.close();
    globalForDb.quickopsDb = undefined;
  }
}

function mapAgent(row: AgentRow): Agent {
  return {
    id: row.id,
    name: row.name,
    skills: parseSkillsJson(row.skills, row.id),
    capacityPoints: row.capacity_points,
  };
}

function mapRequest(row: RequestRow): OpsRequest {
  return {
    id: row.id,
    title: row.title,
    priority: row.priority,
    createdAt: row.created_at,
    skill: row.skill,
    effortPoints: row.effort_points,
    assignedAgentId: row.assigned_agent_id,
    unassignedReason: row.unassigned_reason,
  };
}

export function listAgents(db: Database.Database): Agent[] {
  const rows = db
    .prepare("SELECT id, name, skills, capacity_points FROM agents")
    .all() as AgentRow[];
  return rows.map(mapAgent).sort((a, b) => compareIdsAsc(a.id, b.id));
}

export function listRequests(db: Database.Database): OpsRequest[] {
  const rows = db
    .prepare(
      `SELECT id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason
       FROM requests`
    )
    .all() as RequestRow[];
  return rows.map(mapRequest).sort(compareRequestsAsc);
}

export function listAgentsWithCapacity(
  db: Database.Database
): AgentWithCapacity[] {
  const agents = listAgents(db);
  const requests = listRequests(db);

  const usedByAgent = new Map<string, number>();
  for (const req of requests) {
    if (req.assignedAgentId) {
      usedByAgent.set(
        req.assignedAgentId,
        (usedByAgent.get(req.assignedAgentId) ?? 0) + req.effortPoints
      );
    }
  }

  return agents.map((agent) => {
    const usedCapacity = usedByAgent.get(agent.id) ?? 0;
    return {
      ...agent,
      usedCapacity,
      remainingCapacity: agent.capacityPoints - usedCapacity,
    };
  });
}

export function createRequest(
  db: Database.Database,
  input: CreateRequestInput
): OpsRequest {
  const insertTx = db.transaction(() => {
    const metaRow = db
      .prepare("SELECT value FROM meta WHERE key = 'next_request_num'")
      .get() as { value: string } | undefined;

    const parsedMeta = metaRow ? Number.parseInt(metaRow.value, 10) : Number.NaN;
    const minNext = computeMaxRequestNum(db) + 1;
    const nextNum =
      Number.isInteger(parsedMeta) && parsedMeta >= minNext
        ? parsedMeta
        : minNext;

    const id = `R${nextNum}`;
    const createdAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO requests (
        id, title, priority, created_at, skill, effort_points, assigned_agent_id, unassigned_reason
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)`
    ).run(
      id,
      input.title,
      input.priority,
      createdAt,
      input.skill,
      input.effortPoints
    );

    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run(
      "next_request_num",
      String(nextNum + 1)
    );

    return {
      id,
      title: input.title,
      priority: input.priority,
      createdAt,
      skill: input.skill,
      effortPoints: input.effortPoints,
      assignedAgentId: null,
      unassignedReason: null,
    } satisfies OpsRequest;
  });

  return insertTx();
}

export function runAssignments(db: Database.Database): AssignmentRunSummary {
  const updateStmt = db.prepare(`
    UPDATE requests
    SET assigned_agent_id = ?, unassigned_reason = ?
    WHERE id = ? AND assigned_agent_id IS NULL
  `);

  const runTx = db.transaction(() => {
    const agents = listAgents(db);
    const requests = listRequests(db);
    const { updates, summary } = computeAssignments(agents, requests);

    for (const u of updates) {
      updateStmt.run(u.assignedAgentId, u.unassignedReason, u.id);
    }

    return summary;
  });

  return runTx();
}