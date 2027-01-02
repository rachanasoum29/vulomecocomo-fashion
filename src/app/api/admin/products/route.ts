import { connection } from "next/server";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  readProducts,
  readStorefrontData,
  validateProductInput,
  writeProducts,
  type ProductInput,
} from "@/lib/store-data";

export async function GET() {
  await connection();
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Admin login required." }, { status: 401 });
  }
  try {
    const payload = await readStorefrontData();
    return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load products.";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = (await request.json().catch(() => ({}))) as Partial<ProductInput>;
    const existing = await readProducts();
    const validation = validateProductInput(body, existing);
    if (!validation.ok) {
      return Response.json({ error: validation.error }, { status: 400 });
    }

    const updated = [validation.product, ...existing];
    await writeProducts(updated);
    return Response.json({ ok: true, product: validation.product }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not add product.";
    return Response.json({ error: message }, { status: 500 });
  }
}
