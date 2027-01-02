import { connection } from "next/server";
import { getBackendUrl } from "@/lib/backend";

export async function GET() {
  await connection();
  try {
    const response = await fetch(getBackendUrl("/api/photo-prices"), { cache: "no-store" });
    const body = await response.json();
    return Response.json(body, { status: response.status });
  } catch (error) {
    console.error("Could not retrieve photo prices from the Python backend.", error);
    return Response.json(
      { error: "Python photo-price service is unavailable. Check that the backend is running." },
      { status: 502 },
    );
  }
}
