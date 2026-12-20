// src/app/page.tsx
import OpsQueueClient from "@/components/OpsQueueClient";
import { getDb, listAgentsWithCapacity, listRequests } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const db = getDb();
  const agents = listAgentsWithCapacity(db);
  const requests = listRequests(db);

  return (
    <main className="relative min-h-screen overflow-x-clip bg-[#eef1f6] bg-[radial-gradient(ellipse_at_top_left,_rgba(99,102,241,0.09),_transparent_48%),radial-gradient(ellipse_at_top_right,_rgba(14,165,233,0.08),_transparent_45%),linear-gradient(to_bottom,_#f3f5f9,_#eaedf3)]">
      <OpsQueueClient initialAgents={agents} initialRequests={requests} />
    </main>
  );
}