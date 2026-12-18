import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// Jetway's health check: 200 when the app is up and can reach Postgres.
export async function GET() {
  try {
    await db().query("SELECT 1");
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "database unreachable" }, { status: 503 });
  }
}
