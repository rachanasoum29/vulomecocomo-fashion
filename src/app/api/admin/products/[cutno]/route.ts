import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  extractCutno,
  readMerchandising,
  readProducts,
  validateProductInput,
  writeMerchandising,
  writeProducts,
  type ProductInput,
} from "@/lib/store-data";

export async function PUT(
  request: Request,
  context: { params: Promise<{ cutno: string }> },
) {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Admin login required." }, { status: 401 });
  }
  try {
    const { cutno } = await context.params;
    const targetCutno = decodeURIComponent(cutno).trim();
    const existing = await readProducts();
    const index = existing.findIndex(
      (item) => extractCutno(item).toLowerCase() === targetCutno.toLowerCase(),
    );
    if (index === -1) {
      return Response.json({ error: `Product "${targetCutno}" was not found.` }, { status: 404 });
    }

    const body = (await request.json().catch(() => ({}))) as Partial<ProductInput>;
    const validation = validateProductInput(body, existing, targetCutno);
    if (!validation.ok) {
      return Response.json({ error: validation.error }, { status: 400 });
    }

    const updated = [...existing];
    updated[index] = validation.product;
    await writeProducts(updated);

    // Keep merchandising references aligned if cutno was renamed
    if (validation.cutno.toLowerCase() !== targetCutno.toLowerCase()) {
      const merch = await readMerchandising();
      const replaceId = (id: string) =>
        id.toLowerCase() === targetCutno.toLowerCase() ? validation.cutno : id;
      await writeMerchandising({
        ...merch,
        bestSellers: [...new Set(merch.bestSellers.map(replaceId))],
        hiddenProducts: [...new Set(merch.hiddenProducts.map(replaceId))],
        promotions: merch.promotions.map((promo) => ({
          ...promo,
          productId: replaceId(promo.productId),
        })),
      });
    }

    return Response.json({ ok: true, product: validation.product });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update product.";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ cutno: string }> },
) {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Admin login required." }, { status: 401 });
  }
  try {
    const { cutno } = await context.params;
    const targetCutno = decodeURIComponent(cutno).trim();
    const existing = await readProducts();
    const filtered = existing.filter(
      (item) => extractCutno(item).toLowerCase() !== targetCutno.toLowerCase(),
    );
    if (filtered.length === existing.length) {
      return Response.json({ error: `Product "${targetCutno}" was not found.` }, { status: 404 });
    }

    await writeProducts(filtered);

    const merch = await readMerchandising();
    const isNotTarget = (id: string) => id.toLowerCase() !== targetCutno.toLowerCase();
    await writeMerchandising({
      ...merch,
      bestSellers: merch.bestSellers.filter(isNotTarget),
      hiddenProducts: merch.hiddenProducts.filter(isNotTarget),
      promotions: merch.promotions.filter((promo) => isNotTarget(promo.productId)),
    });

    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not delete product.";
    return Response.json({ error: message }, { status: 500 });
  }
}
