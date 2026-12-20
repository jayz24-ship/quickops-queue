// src/lib/validation.ts
import {
  CreateRequestInput,
  normalizeIsoTimestamp,
  Priority,
  SeedData,
  Skill,
  VALID_PRIORITIES,
  VALID_SKILLS,
} from "./types";

export type ValidationResult =
  | { ok: true; data: CreateRequestInput }
  | { ok: false; errors: Record<string, string> };

export function isValidSkill(value: unknown): value is Skill {
  return typeof value === "string" && VALID_SKILLS.includes(value as Skill);
}

export function isValidPriority(value: unknown): value is Priority {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    VALID_PRIORITIES.includes(value as Priority)
  );
}

export function validateCreateRequest(payload: unknown): ValidationResult {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      ok: false,
      errors: { _form: "Request body must be a JSON object." },
    };
  }

  const raw = payload as Record<string, unknown>;
  const errors: Record<string, string> = {};

  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const titleLength = Array.from(title).length;
  if (titleLength < 3 || titleLength > 120) {
    errors.title = "Title must be between 3 and 120 characters.";
  }

  if (!isValidPriority(raw.priority)) {
    errors.priority = "Priority must be 1, 2, or 3.";
  }

  if (!isValidSkill(raw.skill)) {
    errors.skill = `Skill must be one of: ${VALID_SKILLS.join(", ")}.`;
  }

  const effortPoints = raw.effortPoints;
  if (
    typeof effortPoints !== "number" ||
    !Number.isInteger(effortPoints) ||
    effortPoints < 1 ||
    effortPoints > 5
  ) {
    errors.effortPoints = "Effort points must be an integer between 1 and 5.";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      title,
      priority: raw.priority as Priority,
      skill: raw.skill as Skill,
      effortPoints: effortPoints as number,
    },
  };
}

export function parseSkillsJson(rawJson: string, agentId: string): Skill[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error(`Corrupted skills JSON for agent "${agentId}".`);
  }

  if (!Array.isArray(parsed) || !parsed.every(isValidSkill)) {
    throw new Error(`Invalid skills list stored for agent "${agentId}".`);
  }

  return parsed;
}

export function validateSeedData(raw: unknown): SeedData {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Seed data must be a JSON object.");
  }

  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.agents) || !Array.isArray(obj.requests)) {
    throw new Error("Seed data must contain 'agents' and 'requests' arrays.");
  }

  const agents = obj.agents.map((entry, idx) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Seed agent at index ${idx} must be an object.`);
    }
    const a = entry as Record<string, unknown>;
    if (typeof a.id !== "string" || a.id.trim() === "") {
      throw new Error(`Seed agent at index ${idx} has invalid id.`);
    }
    if (typeof a.name !== "string" || a.name.trim() === "") {
      throw new Error(`Seed agent "${a.id}" has invalid name.`);
    }
    if (!Array.isArray(a.skills) || !a.skills.every(isValidSkill)) {
      throw new Error(`Seed agent "${a.id}" has invalid skills.`);
    }
    if (
      typeof a.capacityPoints !== "number" ||
      !Number.isInteger(a.capacityPoints) ||
      a.capacityPoints < 0
    ) {
      throw new Error(`Seed agent "${a.id}" has invalid capacityPoints.`);
    }

    return {
      id: a.id.trim(),
      name: a.name.trim(),
      skills: a.skills,
      capacityPoints: a.capacityPoints,
    };
  });

  const requests = obj.requests.map((entry, idx) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Seed request at index ${idx} must be an object.`);
    }
    const r = entry as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.trim() === "") {
      throw new Error(`Seed request at index ${idx} has invalid id.`);
    }
    if (typeof r.createdAt !== "string") {
      throw new Error(`Seed request "${r.id}" has invalid createdAt.`);
    }

    const validated = validateCreateRequest({
      title: r.title,
      priority: r.priority,
      skill: r.skill,
      effortPoints: r.effortPoints,
    });
    if (!validated.ok) {
      throw new Error(
        `Seed request "${r.id}" failed validation: ${JSON.stringify(validated.errors)}`
      );
    }

    return {
      id: r.id.trim(),
      ...validated.data,
      createdAt: normalizeIsoTimestamp(r.createdAt),
    };
  });

  return { agents, requests };
}