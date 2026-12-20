// src/app/api/requests/route.ts
import { NextResponse } from "next/server";
import { createRequest, getDb } from "@/lib/db";
import { validateCreateRequest } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Malformed JSON body." },
      { status: 400 }
    );
  }

  const validation = validateCreateRequest(body);
  if (!validation.ok) {
    return NextResponse.json(
      { error: "Validation failed.", fieldErrors: validation.errors },
      { status: 400 }
    );
  }

  try {
    const db = getDb();
    const created = createRequest(db, validation.data);
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/requests failed:", err);
    return NextResponse.json(
      { error: "Failed to save request." },
      { status: 500 }
    );
  }
}