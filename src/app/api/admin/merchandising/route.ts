import { isAdminAuthenticated } from "@/lib/admin-auth";
import {
  DEFAULT_PAYMENT_QRS,
  readMerchandising,
  writeMerchandising,
  type MerchandisingConfig,
  type PaymentQrs,
  type PromotionRule,
} from "@/lib/store-data";

export async function PUT(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Admin login required." }, { status: 401 });
  }
  try {
    const body = (await request.json().catch(() => ({}))) as Partial<MerchandisingConfig>;
    const current = await readMerchandising();
    const bestSellers = Array.isArray(body.bestSellers)
      ? [...new Set(body.bestSellers.map((v) => String(v).trim()).filter(Boolean))]
      : current.bestSellers;
    const hiddenProducts = Array.isArray(body.hiddenProducts)
      ? [...new Set(body.hiddenProducts.map((v) => String(v).trim()).filter(Boolean))]
      : current.hiddenProducts;

    const promotions: PromotionRule[] = [];
    const seenIds = new Set<string>();
    const rawPromotions = Array.isArray(body.promotions) ? body.promotions : current.promotions;
    for (const rawPromo of rawPromotions) {
      const productId = String(rawPromo?.productId ?? "").trim();
      const discountPercent = Number(rawPromo?.discountPercent);
      if (!productId) {
        return Response.json({ error: "Discount product ID cannot be empty." }, { status: 400 });
      }
      if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
        return Response.json(
          { error: `Discount for ${productId} must be between 0% and 100%.` },
          { status: 400 },
        );
      }
      if (discountPercent === 0 || seenIds.has(productId)) continue;
      seenIds.add(productId);
      promotions.push({
        productId,
        discountPercent: Math.round(discountPercent * 100) / 100,
        description:
          String(rawPromo?.description ?? "").trim() ||
          "Explore this selected style at a special price while this offer is available.",
        conditions:
          String(rawPromo?.conditions ?? "").trim() || "Valid for the selected product only.",
      });
    }

    const rawQrs = body.paymentQrs ?? current.paymentQrs;
    const cleanQr = (value: unknown, fallback: string) => {
      const str = typeof value === "string" ? value.trim() : "";
      if (!str) return fallback;
      if (!str.startsWith("/") && !str.startsWith("http://") && !str.startsWith("https://")) {
        throw new Error("Payment QR URL must start with /, http://, or https://.");
      }
      return str;
    };
    const paymentQrs: PaymentQrs = {
      aba: cleanQr(rawQrs?.aba, DEFAULT_PAYMENT_QRS.aba),
      wing: cleanQr(rawQrs?.wing, DEFAULT_PAYMENT_QRS.wing),
      ac: cleanQr(rawQrs?.ac, DEFAULT_PAYMENT_QRS.ac),
    };

    const rawHeroImages = body.heroImages ?? current.heroImages;
    const heroImages = Array.isArray(rawHeroImages)
      ? rawHeroImages.map((item) => (typeof item === "string" ? item.trim() : ""))
      : null;
    if (
      !heroImages ||
      heroImages.some(
        (image) =>
          !image ||
          (!image.startsWith("/") && !image.startsWith("https://")) ||
          image.startsWith("//"),
      )
    ) {
      return Response.json(
        { error: "Each hero image must be a site path or an HTTPS URL." },
        { status: 400 },
      );
    }

    const config: MerchandisingConfig = {
      bestSellers,
      hiddenProducts,
      promotions,
      paymentQrs,
      heroImages,
    };
    await writeMerchandising(config);
    return Response.json({ ok: true, ...config });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save merchandising rules.";
    return Response.json({ error: message }, { status: 500 });
  }
}
