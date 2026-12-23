import { connection } from "next/server";

export async function GET() {
  await connection();
  try {
    const response = await fetch("http://127.0.0.1:8000/api/wf10", { cache: "no-store" });
    const body = await response.json();
    return Response.json(body, { status: response.status });
  } catch {
    return Response.json(
      { error: "Python SQL backend is unavailable. Start it with `py -3.12 backend/api.py`." },
      { status: 502 },
    );
  }
}