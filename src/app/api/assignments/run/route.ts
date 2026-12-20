// src/app/api/assignments/run/route.ts
import { NextResponse } from "next/server";
import {
  getDb,
  listAgentsWithCapacity,
  listRequests,
  runAssignments,
} from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const db = getDb();
    const summary = runAssignments(db);
    const agents = listAgentsWithCapacity(db);
    const requests = listRequests(db);

    return NextResponse.json(
      {
        ...summary,
        agents,
        requests,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/assignments/run failed:", err);
    return NextResponse.json(
      { error: "Failed to run assignment." },
      { status: 500 }
    );
  }
}