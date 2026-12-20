# QuickOps — Ops Queue

A full-stack operational request triage and deterministic assignment application built with **Next.js (App Router)**, **TypeScript**, **SQLite (`better-sqlite3`)**, **Tailwind CSS**, and **Vitest**.

Coordinators can inspect live agent capacity, filter incoming operational requests by priority and assignment status, add new validated requests, and run deterministic assignments that persist across server restarts.

---

## Screenshots

### 1. Initial Seeded State (Before Running Assignment)

Overview showing 9 pending requests and 12/12 total capacity points available across Anika (`A1`), Dev (`A2`), and Mira (`A3`):

![Initial Overview](./docs/01-initial-overview.png)

Seeded queue sorted by priority, timestamp, and ID prior to assignment:

![Initial Queue](./docs/02-initial-queue.png)

### 2. After Running Assignment

Overview after clicking **Run assignment** — 6 requests assigned, 3 remaining unassigned (`R105`, `R106`, `R108`) with explicit reasons, and updated live capacity (`A1: 0/4`, `A2: 0/5`, `A3: 1/3`):

![Post-Assignment Overview](./docs/03-assigned-overview.jpg)

Updated queue showing assigned agents and unassigned explanations (`no_matching_skill` and `no_capacity`):

![Post-Assignment Queue](./docs/04-assigned-queue.png)

---

## Setup & Run Commands

### Prerequisites
- **Node.js 20 or 22 LTS** (recommended for prebuilt `better-sqlite3` binaries; newer non-LTS versions may require C++ native build tools such as Python and Visual Studio Build Tools / `build-essential`)
- **npm**

### Install & Start Development Server
```bash
npm install
npm run dev