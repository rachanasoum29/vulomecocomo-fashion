import { connection } from "next/server";
import { getBackendUrl } from "@/lib/backend";

export async function GET() {
  await connection();
  try {
    const response = await fetch(getBackendUrl("/api/wf10"), { cache: "no-store" });
    const body = await response.json();
    return Response.json(body, { status: response.status });
  } catch (error) {
    const message =
      error instanceof Error && error.message.includes("BACKEND_API_URL")
        ? error.message
        : "Python SQL backend is unavailable. Start it with `py -3.12 backend/api.py` or configure BACKEND_API_URL.";
    return Response.json({ error: message }, { status: 502 });
  }
}