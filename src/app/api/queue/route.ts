// src/app/api/queue/route.ts
import { NextResponse } from "next/server";
import { getDb, listAgentsWithCapacity, listRequests } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    const agents = listAgentsWithCapacity(db);
    const requests = listRequests(db);

    return NextResponse.json({ agents, requests }, { status: 200 });
  } catch (err) {
    console.error("GET /api/queue failed:", err);
    return NextResponse.json(
      { error: "Failed to load queue data." },
      { status: 500 }
    );
  }
}