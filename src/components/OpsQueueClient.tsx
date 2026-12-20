// src/components/OpsQueueClient.tsx
"use client";

import { FormEvent, useMemo, useState } from "react";
import {
  AgentWithCapacity,
  AssignmentRunSummary,
  compareRequestsAsc,
  OpsRequest,
  Priority,
  Skill,
  UnassignedReason,
  VALID_SKILLS,
} from "@/lib/types";
import { validateCreateRequest } from "@/lib/validation";

interface Props {
  initialAgents: AgentWithCapacity[];
  initialRequests: OpsRequest[];
}

const PRIORITY_META: Record<
  Priority,
  { label: string; dot: string; badge: string }
> = {
  1: {
    label: "P1 · High",
    dot: "bg-rose-500",
    badge: "bg-rose-50/90 text-rose-700 border-rose-200/80",
  },
  2: {
    label: "P2 · Medium",
    dot: "bg-amber-500",
    badge: "bg-amber-50/90 text-amber-800 border-amber-200/80",
  },
  3: {
    label: "P3 · Low",
    dot: "bg-slate-400",
    badge: "bg-slate-100/90 text-slate-600 border-slate-200/80",
  },
};

const SKILL_BADGE: Record<Skill, string> = {
  api: "bg-indigo-50/90 text-indigo-700 border-indigo-200/70",
  ui: "bg-violet-50/90 text-violet-700 border-violet-200/70",
  data: "bg-cyan-50/90 text-cyan-800 border-cyan-200/70",
  security: "bg-rose-50/90 text-rose-700 border-rose-200/70",
};

const REASON_LABELS: Record<UnassignedReason, string> = {
  no_matching_skill: "No agent has required skill",
  no_capacity: "No eligible agent has enough capacity",
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatUtcTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = String(d.getUTCDate()).padStart(2, "0");
  const month = MONTHS[d.getUTCMonth()];
  const year = d.getUTCFullYear();
  const hours = String(d.getUTCHours()).padStart(2, "0");
  const mins = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year} · ${hours}:${mins} UTC`;
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export default function OpsQueueClient({
  initialAgents,
  initialRequests,
}: Props) {
  const [agents, setAgents] = useState<AgentWithCapacity[]>(initialAgents);
  const [requests, setRequests] = useState<OpsRequest[]>(initialRequests);

  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [assignmentFilter, setAssignmentFilter] = useState<string>("all");

  const [isRunning, setIsRunning] = useState(false);
  const [runSummary, setRunSummary] = useState<AssignmentRunSummary | null>(
    null
  );
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>(2);
  const [skill, setSkill] = useState<Skill>("api");
  const [effortInput, setEffortInput] = useState<string>("2");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const agentById = useMemo(
    () => new Map(agents.map((a) => [a.id, a])),
    [agents]
  );

  const stats = useMemo(() => {
    const assigned = requests.filter((r) => r.assignedAgentId !== null).length;
    const unassigned = requests.length - assigned;
    const totalCapacity = agents.reduce((acc, a) => acc + a.capacityPoints, 0);
    const remainingCapacity = agents.reduce(
      (acc, a) => acc + a.remainingCapacity,
      0
    );
    return {
      total: requests.length,
      assigned,
      unassigned,
      totalCapacity,
      remainingCapacity,
    };
  }, [agents, requests]);

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (
        priorityFilter !== "all" &&
        req.priority !== Number(priorityFilter)
      ) {
        return false;
      }
      if (assignmentFilter === "assigned" && req.assignedAgentId === null) {
        return false;
      }
      if (assignmentFilter === "unassigned" && req.assignedAgentId !== null) {
        return false;
      }
      return true;
    });
  }, [requests, priorityFilter, assignmentFilter]);

  const trimmedTitleLen = Array.from(title.trim()).length;

  async function refreshQueue() {
    const res = await fetch("/api/queue", { cache: "no-store" });
    if (!res.ok) throw new Error("Failed to refresh queue.");
    const data = await res.json();
    setAgents(data.agents);
    setRequests(data.requests);
  }

  async function handleRunAssignment() {
    setIsRunning(true);
    setBannerError(null);
    setFormSuccess(null);

    try {
      const res = await fetch("/api/assignments/run", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to run assignment.");
      }

      setAgents(data.agents);
      setRequests(data.requests);
      setRunSummary({
        assignedCount: data.assignedCount,
        unassignedIds: data.unassignedIds,
        unassignedDetails: data.unassignedDetails,
      });
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Unexpected error occurred."
      );
    } finally {
      setIsRunning(false);
    }
  }

  async function handleCreateRequest(e: FormEvent) {
    e.preventDefault();
    setFormErrors({});
    setFormSuccess(null);
    setBannerError(null);

    const parsedEffort =
      effortInput.trim() === "" ? Number.NaN : Number(effortInput);

    const clientValidation = validateCreateRequest({
      title,
      priority,
      skill,
      effortPoints: parsedEffort,
    });

    if (!clientValidation.ok) {
      setFormErrors(clientValidation.errors);
      return;
    }

    setIsSubmitting(true);
    let createdRequest: OpsRequest | null = null;

    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clientValidation.data),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data.fieldErrors) {
          setFormErrors(data.fieldErrors);
        } else {
          setFormErrors({ _form: data.error || "Failed to create request." });
        }
        return;
      }

      const created = data.request as OpsRequest;
      createdRequest = created;

      setTitle("");
      setPriority(2);
      setSkill("api");
      setEffortInput("2");
      setRunSummary(null);
      setFormSuccess(`Created request ${created.id}.`);
      setRequests((prev) => [...prev, created].sort(compareRequestsAsc));
    } catch {
      setFormErrors({ _form: "Network error while creating request." });
      return;
    } finally {
      setIsSubmitting(false);
    }

    if (!createdRequest) {
      return;
    }

    try {
      await refreshQueue();
    } catch {
      setBannerError(
        `Request ${createdRequest.id} was saved, but syncing the latest queue failed. Reload the page if needed.`
      );
    }
  }

  function renderEffortDots(points: number) {
    return (
      <div className="inline-flex items-center gap-2">
        <span
          className="inline-flex items-center gap-1"
          aria-hidden="true"
        >
          {[1, 2, 3, 4, 5].map((dot) => (
            <span
              key={dot}
              className={`h-1.5 w-1.5 rounded-full transition-colors ${
                dot <= points ? "bg-slate-700" : "bg-slate-200"
              }`}
            />
          ))}
        </span>
        <span className="tabular-nums text-xs font-medium text-slate-600">
          {points} pt{points === 1 ? "" : "s"}
        </span>
      </div>
    );
  }

  function renderStatus(req: OpsRequest) {
    if (req.assignedAgentId) {
      const agent = agentById.get(req.assignedAgentId);
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-2.5 py-1 text-xs font-medium text-emerald-800">
          <span
            className="h-1.5 w-1.5 rounded-full bg-emerald-500"
            aria-hidden="true"
          />
          {agent ? `${agent.id} · ${agent.name}` : req.assignedAgentId}
        </span>
      );
    }

    if (req.unassignedReason) {
      return (
        <div className="flex flex-col gap-1">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-rose-200/80 bg-rose-50/90 px-2.5 py-0.5 text-xs font-medium text-rose-700">
            <span
              className="h-1.5 w-1.5 rounded-full bg-rose-500"
              aria-hidden="true"
            />
            {req.unassignedReason}
          </span>
          <span className="text-[11px] text-slate-500">
            {REASON_LABELS[req.unassignedReason]}
          </span>
        </div>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-100/80 px-2.5 py-1 text-xs font-medium text-slate-500">
        <span
          className="h-1.5 w-1.5 rounded-full bg-slate-400"
          aria-hidden="true"
        />
        Pending assignment
      </span>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
      {/* Header Surface */}
      <header className="rounded-2xl border border-slate-200/80 bg-white/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] backdrop-blur-md sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-slate-900 to-indigo-950 text-white shadow-sm">
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 6h16M4 12h10M4 18h14"
                />
                <circle cx="19" cy="12" r="2.2" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-2xl">
                  QuickOps Request Queue
                </h1>
                <span className="hidden rounded-full border border-indigo-200/70 bg-indigo-50/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 sm:inline-flex">
                  Deterministic Triage
                </span>
              </div>
              <p className="mt-0.5 text-sm text-slate-500">
                Prioritize incoming work and assign requests based on skills and live agent capacity.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRunAssignment}
            disabled={isRunning}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRunning ? (
              <svg
                className="h-4 w-4 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="3"
                />
                <path
                  className="opacity-80"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
                />
              </svg>
            ) : (
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M8 5.14v13.72a1 1 0 001.53.85l10.8-6.86a1 1 0 000-1.7L9.53 4.29A1 1 0 008 5.14z" />
              </svg>
            )}
            {isRunning ? "Running assignment..." : "Run assignment"}
          </button>
        </div>

        {/* Summary Telemetry Strip */}
        <div className="mt-5 grid grid-cols-2 gap-2.5 border-t border-slate-200/70 pt-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200/60 bg-slate-50/70 px-3.5 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Total Queue
            </div>
            <div className="mt-0.5 tabular-nums text-lg font-semibold text-slate-900">
              {stats.total}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200/50 bg-emerald-50/40 px-3.5 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-700/70">
              Assigned
            </div>
            <div className="mt-0.5 tabular-nums text-lg font-semibold text-emerald-800">
              {stats.assigned}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200/50 bg-amber-50/40 px-3.5 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-amber-700/70">
              Unassigned
            </div>
            <div className="mt-0.5 tabular-nums text-lg font-semibold text-amber-900">
              {stats.unassigned}
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200/50 bg-indigo-50/40 px-3.5 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-indigo-700/70">
              Free Capacity
            </div>
            <div className="mt-0.5 tabular-nums text-lg font-semibold text-indigo-950">
              {stats.remainingCapacity}
              <span className="text-xs font-normal text-slate-500">
                {" "}
                / {stats.totalCapacity} pts
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Alerts & Run Feedback */}
      {bannerError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-rose-200/90 bg-rose-50/90 px-4 py-3 text-sm text-rose-800 shadow-xs"
        >
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-xs font-medium text-rose-700 hover:text-rose-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {runSummary && (
        <div
          role="status"
          className="rounded-2xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/90 via-white/90 to-sky-50/80 p-4 text-sm text-slate-800 shadow-xs backdrop-blur-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium text-slate-900">
                Assignment run complete —{" "}
                <span className="font-semibold text-emerald-700">
                  {runSummary.assignedCount} newly assigned
                </span>
                ,{" "}
                <span className="font-semibold text-slate-700">
                  {runSummary.unassignedIds.length} remaining unassigned
                </span>
                .
              </p>
              {runSummary.unassignedDetails.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {runSummary.unassignedDetails.map((item) => (
                    <div
                      key={item.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-white/90 px-2.5 py-1 text-xs text-slate-700"
                    >
                      <span className="font-mono font-medium text-slate-900">
                        {item.id}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="max-w-[180px] truncate">{item.title}</span>
                      <code className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700">
                        {item.reason}
                      </code>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setRunSummary(null)}
              className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-200/50 hover:text-slate-800"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Agent Capacity Cards */}
      <section aria-label="Agent capacity">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-500">
            Agents & Capacity
          </h2>
          <span className="text-xs text-slate-400">
            Tie-break: most capacity left, then lowest ID
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          {agents.map((agent) => {
            const pct =
              agent.capacityPoints > 0
                ? Math.min(
                    100,
                    Math.round((agent.usedCapacity / agent.capacityPoints) * 100)
                  )
                : 100;
            const isFull = agent.remainingCapacity <= 0;

            return (
              <div
                key={agent.id}
                className="group rounded-2xl border border-slate-200/80 bg-white/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] backdrop-blur-sm transition-all hover:border-slate-300/90 hover:bg-white/95"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200/80 bg-gradient-to-br from-slate-100 to-slate-200/70 text-xs font-semibold text-slate-700">
                      {getInitials(agent.name)}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {agent.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {agent.id}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`tabular-nums text-xs font-semibold ${
                        isFull ? "text-rose-600" : "text-slate-700"
                      }`}
                    >
                      {agent.remainingCapacity} / {agent.capacityPoints} pts
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {isFull ? "At capacity" : "available"}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {agent.skills.map((s) => (
                    <span
                      key={s}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${SKILL_BADGE[s]}`}
                    >
                      {s}
                    </span>
                  ))}
                </div>

                {/* Segmented Capacity Bar */}
                <div
                  className="mt-3.5 flex gap-1"
                  role="progressbar"
                  aria-valuenow={agent.usedCapacity}
                  aria-valuemin={0}
                  aria-valuemax={agent.capacityPoints}
                  aria-label={`${agent.name} used ${agent.usedCapacity} of ${agent.capacityPoints} capacity points`}
                >
                  {Array.from({ length: agent.capacityPoints }).map((_, i) => {
                    const filled = i < agent.usedCapacity;
                    return (
                      <span
                        key={i}
                        className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${
                          filled
                            ? pct >= 100
                              ? "bg-slate-800"
                              : "bg-indigo-600"
                            : "bg-slate-200/80"
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Add Request Form */}
      <section className="rounded-2xl border border-slate-200/80 bg-white/80 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] backdrop-blur-sm">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Add Request
            </h2>
            <p className="text-xs text-slate-500">
              New requests enter as pending until you run assignment.
            </p>
          </div>
          <span
            className={`tabular-nums text-[11px] font-medium ${
              trimmedTitleLen > 120 ? "text-rose-600" : "text-slate-400"
            }`}
          >
            {trimmedTitleLen} / 120 chars
          </span>
        </div>

        <form
          onSubmit={handleCreateRequest}
          className="grid grid-cols-1 gap-3.5 sm:grid-cols-12"
          noValidate
        >
          <div className="sm:col-span-5">
            <label
              htmlFor="req-title"
              className="block text-xs font-medium text-slate-600"
            >
              Title
            </label>
            <input
              id="req-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fix checkout webhook retry"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              required
            />
            {formErrors.title && (
              <p className="mt-1 text-xs text-rose-600">{formErrors.title}</p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="req-priority"
              className="block text-xs font-medium text-slate-600"
            >
              Priority
            </label>
            <select
              id="req-priority"
              value={priority}
              onChange={(e) => setPriority(Number(e.target.value) as Priority)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-900 transition-colors focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            >
              <option value={1}>P1 · High</option>
              <option value={2}>P2 · Medium</option>
              <option value={3}>P3 · Low</option>
            </select>
            {formErrors.priority && (
              <p className="mt-1 text-xs text-rose-600">
                {formErrors.priority}
              </p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="req-skill"
              className="block text-xs font-medium text-slate-600"
            >
              Skill
            </label>
            <select
              id="req-skill"
              value={skill}
              onChange={(e) => setSkill(e.target.value as Skill)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm text-slate-900 transition-colors focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            >
              {VALID_SKILLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {formErrors.skill && (
              <p className="mt-1 text-xs text-rose-600">{formErrors.skill}</p>
            )}
          </div>

          <div className="sm:col-span-1">
            <label
              htmlFor="req-effort"
              className="block text-xs font-medium text-slate-600"
            >
              Effort
            </label>
            <input
              id="req-effort"
              type="number"
              min={1}
              max={5}
              step={1}
              value={effortInput}
              onChange={(e) => setEffortInput(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-sm tabular-nums text-slate-900 transition-colors focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            />
            {formErrors.effortPoints && (
              <p className="mt-1 text-xs text-rose-600">
                {formErrors.effortPoints}
              </p>
            )}
          </div>

          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs transition-all hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 5v14M5 12h14"
                />
              </svg>
              {isSubmitting ? "Adding..." : "Add request"}
            </button>
          </div>
        </form>

        {formErrors._form && (
          <p className="mt-2.5 text-xs text-rose-600">{formErrors._form}</p>
        )}
        {formSuccess && (
          <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <span
              className="h-1.5 w-1.5 rounded-full bg-emerald-500"
              aria-hidden="true"
            />
            {formSuccess}
          </p>
        )}
      </section>

      {/* Queue Section */}
      <section className="space-y-3">
        {/* Toolbar with Segmented Pill Filters */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/75 px-4 py-3 backdrop-blur-sm lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Request Queue
            </h2>
            <span className="rounded-full bg-slate-200/70 px-2 py-0.5 tabular-nums text-xs font-medium text-slate-700">
              {filteredRequests.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Priority Segmented Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Priority
              </span>
              <div
                className="inline-flex rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5"
                role="group"
                aria-label="Filter by priority"
              >
                {[
                  { value: "all", label: "All" },
                  { value: "1", label: "P1" },
                  { value: "2", label: "P2" },
                  { value: "3", label: "P3" },
                ].map((opt) => {
                  const active = priorityFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPriorityFilter(opt.value)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                        active
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Assignment Segmented Filter */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Status
              </span>
              <div
                className="inline-flex rounded-xl border border-slate-200/80 bg-slate-100/80 p-0.5"
                role="group"
                aria-label="Filter by assignment status"
              >
                {[
                  { value: "all", label: "All" },
                  { value: "assigned", label: "Assigned" },
                  { value: "unassigned", label: "Unassigned" },
                ].map((opt) => {
                  const active = assignmentFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAssignmentFilter(opt.value)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-all ${
                        active
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-500 hover:text-slate-800"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-hidden rounded-2xl border border-slate-200/80 bg-white/85 shadow-[0_1px_2px_rgba(15,23,42,0.03)] backdrop-blur-sm md:block">
          <table className="min-w-full divide-y divide-slate-200/70 text-left text-sm">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Request</th>
                <th className="px-4 py-3.5">Priority</th>
                <th className="px-4 py-3.5">Skill</th>
                <th className="px-4 py-3.5">Effort</th>
                <th className="px-5 py-3.5">Assignment / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60">
              {filteredRequests.map((req) => (
                <tr
                  key={req.id}
                  className="transition-colors hover:bg-indigo-50/30"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="rounded-md border border-slate-200/80 bg-slate-100/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                        {req.id}
                      </span>
                      <span className="font-medium text-slate-900">
                        {req.title}
                      </span>
                    </div>
                    <div className="mt-1 pl-[3.1rem] text-[11px] text-slate-400">
                      {formatUtcTimestamp(req.createdAt)}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${PRIORITY_META[req.priority].badge}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${PRIORITY_META[req.priority].dot}`}
                        aria-hidden="true"
                      />
                      {PRIORITY_META[req.priority].label}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${SKILL_BADGE[req.skill]}`}
                    >
                      {req.skill}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    {renderEffortDots(req.effortPoints)}
                  </td>
                  <td className="px-5 py-3.5">{renderStatus(req)}</td>
                </tr>
              ))}
              {filteredRequests.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-10 text-center text-sm text-slate-500"
                  >
                    No requests match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile / Narrow-Screen Cards */}
        <div className="space-y-3 md:hidden">
          {filteredRequests.map((req) => (
            <article
              key={req.id}
              className="space-y-3 rounded-2xl border border-slate-200/80 bg-white/85 p-4 shadow-xs backdrop-blur-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-md border border-slate-200/80 bg-slate-100/80 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                    {req.id}
                  </span>
                  <h3 className="mt-1.5 text-sm font-semibold text-slate-900">
                    {req.title}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {formatUtcTimestamp(req.createdAt)}
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${PRIORITY_META[req.priority].badge}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${PRIORITY_META[req.priority].dot}`}
                    aria-hidden="true"
                  />
                  {PRIORITY_META[req.priority].label}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <span
                  className={`rounded-md border px-2 py-0.5 text-xs font-medium ${SKILL_BADGE[req.skill]}`}
                >
                  {req.skill}
                </span>
                {renderEffortDots(req.effortPoints)}
              </div>

              <div>{renderStatus(req)}</div>
            </article>
          ))}
          {filteredRequests.length === 0 && (
            <p className="rounded-2xl border border-slate-200/80 bg-white/85 p-8 text-center text-sm text-slate-500">
              No requests match the current filters.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}