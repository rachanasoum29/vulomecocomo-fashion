import { connection } from "next/server";
import { readStorefrontData } from "@/lib/store-data";

export async function GET() {
  await connection();
  try {
    const payload = await readStorefrontData();
    return Response.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to load storefront data.", error);
    return Response.json({ error: "Could not load storefront data." }, { status: 500 });
  }
}
