import { connection } from "next/server";
import { isAdminAuthenticated } from "@/lib/admin-auth";

export async function GET() {
  await connection();
  const authenticated = await isAdminAuthenticated();
  return Response.json({ authenticated }, { headers: { "Cache-Control": "no-store" } });
}
