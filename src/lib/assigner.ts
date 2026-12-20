
import {
  Agent,
  AssignmentRunSummary,
  compareIdsAsc,
  compareRequestsAsc,
  OpsRequest,
  UnassignedDetail,
  UnassignedReason,
} from "./types";

export interface AssignmentUpdate {
  id: string;
  assignedAgentId: string | null;
  unassignedReason: UnassignedReason | null;
}

export interface AssignmentResult {
  updates: AssignmentUpdate[];
  summary: AssignmentRunSummary;
}

export function computeAssignments(
  agents: Agent[],
  requests: OpsRequest[]
): AssignmentResult {

  // 1. Account for capacity already consumed by 
  const remainingByAgent = new Map<string, number>();
  for (const agent of agents) {
    remainingByAgent.set(agent.id, agent.capacityPoints);
  }

  for (const req of requests) {
    if (req.assignedAgentId !== null) {
      const current = remainingByAgent.get(req.assignedAgentId) ?? 0;
      remainingByAgent.set(req.assignedAgentId, current - req.effortPoints);
    }
  }


  // 2. process only unassigned requests in priority ASC, createdAt ASC, id ASC order by using campareRequestAsc 
  const unassigned = requests.filter((r) => r.assignedAgentId === null).sort(compareRequestsAsc);

  const updates: AssignmentUpdate[] = [];
  let assignedCount = 0;
  const unassignedDetails: UnassignedDetail[] = [];



  // 3. evaluate each unassigned request 
  for (const req of unassigned) {
    const skilledAgents = agents.filter((a) => a.skills.includes(req.skill));

    if (skilledAgents.length === 0) {
      updates.push({
        id: req.id,
        assignedAgentId: null,
        unassignedReason: "no_matching_skill",
      });
      unassignedDetails.push({
        id: req.id,
        title: req.title,
        reason: "no_matching_skill",
      });
      continue;
    }

    const eligibleAgents = skilledAgents.filter((a) => {
      const rem = remainingByAgent.get(a.id) ?? 0;
      return rem >= req.effortPoints;
    });

    if (eligibleAgents.length === 0) {
      updates.push({
        id: req.id,
        assignedAgentId: null,
        unassignedReason: "no_capacity",
      });
      unassignedDetails.push({
        id: req.id,
        title: req.title,
        reason: "no_capacity",
      });
      continue;
    }

    // selecting agent with most remaining capacity after assignment and breaking ties by lowest agent ID
    eligibleAgents.sort((a, b) => {
      const remAfterA = (remainingByAgent.get(a.id) ?? 0) - req.effortPoints;
      const remAfterB = (remainingByAgent.get(b.id) ?? 0) - req.effortPoints;
      if (remAfterB !== remAfterA) return remAfterB - remAfterA;
      return compareIdsAsc(a.id, b.id);
    });

    const chosen = eligibleAgents[0];
    const currentRem = remainingByAgent.get(chosen.id) ?? 0;
    remainingByAgent.set(chosen.id, currentRem - req.effortPoints);

    updates.push({
      id: req.id,
      assignedAgentId: chosen.id,
      unassignedReason: null,
    });
    assignedCount += 1;
  }

  return {
    updates,
    summary: {
      assignedCount,
      unassignedIds: unassignedDetails.map((d) => d.id),
      unassignedDetails,
    },
  };
}