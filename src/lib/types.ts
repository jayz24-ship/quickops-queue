export const VALID_SKILLS = ["api", "ui", "data", "security"] as const;
export type Skill = (typeof VALID_SKILLS)[number];

export const VALID_PRIORITIES = [1, 2, 3] as const;
export type Priority = (typeof VALID_PRIORITIES)[number];

export type UnassignedReason = "no_matching_skill" | "no_capacity";

export interface Agent {
  id: string;
  name: string;
  skills: Skill[];
  capacityPoints: number;
}

export interface AgentWithCapacity extends Agent {
  usedCapacity: number;
  remainingCapacity: number;
}

export interface OpsRequest {
  id: string;
  title: string;
  priority: Priority;
  createdAt: string;
  skill: Skill;
  effortPoints: number;
  assignedAgentId: string | null;
  unassignedReason: UnassignedReason | null;
}

export interface CreateRequestInput {
  title: string;
  priority: Priority;
  skill: Skill;
  effortPoints: number;
}

export interface UnassignedDetail {
  id: string;
  title: string;
  reason: UnassignedReason;
}

export interface AssignmentRunSummary {
  assignedCount: number;
  unassignedIds: string[];
  unassignedDetails: UnassignedDetail[];
}

export interface SeedData {
  agents: Array<{
    id: string;
    name: string;
    skills: Skill[];
    capacityPoints: number;
  }>;
  requests: Array<{
    id: string;
    title: string;
    priority: Priority;
    createdAt: string;
    skill: Skill;
    effortPoints: number;
  }>;
}

export function compareIdsAsc(a: string, b: string): number {
  const cmp = a.localeCompare(b, "en", { numeric: true });
  if (cmp !== 0) return cmp;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function compareRequestsAsc(a: OpsRequest, b: OpsRequest): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  const timeDiff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (timeDiff !== 0) return timeDiff;
  return compareIdsAsc(a.id, b.id);
}


export function normalizeIsoTimestamp(value: string): string {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid ISO timestamp: "${value}"`);
  }
  return new Date(ms).toISOString();
}