import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export interface RawProduct {
  name: string;
  Image: string;
  images?: string[];
  ID: string;
  Style: string;
  color: string;
  Price: number;
  total_balance?: number;
}

export interface PromotionRule {
  productId: string;
  discountPercent: number;
  description: string;
  conditions: string;
}

export interface PaymentQrs {
  aba: string;
  wing: string;
  ac: string;
}

export const DEFAULT_PAYMENT_QRS: PaymentQrs = {
  aba: "/images/payments/qr-aba.png",
  wing: "/images/payments/qr-wing.png",
  ac: "/images/payments/qr-ac.png",
};

export const DEFAULT_HERO_IMAGE = "/images/hero.jpeg";
export const DEFAULT_HERO_IMAGES = [DEFAULT_HERO_IMAGE];

export interface MerchandisingConfig {
  bestSellers: string[];
  hiddenProducts: string[];
  promotions: PromotionRule[];
  paymentQrs: PaymentQrs;
  heroImages: string[];
}

export interface StorefrontPayload {
  data: RawProduct[];
  bestSellers: string[];
  hiddenProducts: string[];
  promotions: PromotionRule[];
  paymentQrs: PaymentQrs;
  heroImages: string[];
}

export interface ProductInput {
  name: string;
  style: string;
  cutno: string;
  color: string;
  printno: string;
  price: number;
  stock: number;
  images: string[];
}

const PRODUCTS_FILE = path.join(process.cwd(), "public", "data", "products.json");
const MERCH_FILE = path.join(process.cwd(), "public", "data", "merchandising.json");
const UPLOADS_DIR = path.join(process.cwd(), "public", "images", "uploads");

const BLOB_API_URL = "https://blob.vercel-storage.com";
const BLOB_PRODUCTS_PATH = "store-data/products.json";
const BLOB_MERCH_PATH = "store-data/merchandising.json";

type StoredMerchandisingConfig = Partial<MerchandisingConfig> & {
  heroImage?: unknown;
};

function getBlobToken(): string {
  return (process.env.BLOB_READ_WRITE_TOKEN || "").trim();
}

export function extractCutno(product: Pick<RawProduct, "Style">): string {
  const parts = String(product.Style || "").split("/").map((s) => s.trim());
  return (parts[1] || "").trim().replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function extractStyleCode(product: Pick<RawProduct, "Style">): string {
  const parts = String(product.Style || "").split("/").map((s) => s.trim());
  return (parts[0] || "").trim();
}

async function readBlobJson<T>(pathname: string, token: string): Promise<T | null> {
  const listRes = await fetch(`${BLOB_API_URL}?prefix=${encodeURIComponent(pathname)}&limit=1`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!listRes.ok) {
    throw new Error(`Failed to list Vercel Blob (${listRes.status}).`);
  }
  const listBody = (await listRes.json()) as { blobs?: Array<{ pathname: string; url: string }> };
  const match = listBody.blobs?.find((b) => b.pathname === pathname);
  if (!match) return null;

  const dataRes = await fetch(match.url, { cache: "no-store" });
  if (!dataRes.ok) {
    throw new Error(`Failed to read Vercel Blob (${dataRes.status}).`);
  }
  return (await dataRes.json()) as T;
}

async function writeBlobData(
  pathname: string,
  body: BodyInit,
  contentType: string,
  token: string,
  addRandomSuffix = false,
): Promise<string> {
  const res = await fetch(`${BLOB_API_URL}/${pathname}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "x-api-version": "7",
      "x-content-type": contentType,
      "x-add-random-suffix": addRandomSuffix ? "1" : "0",
      "x-cache-control-max-age": contentType === "application/json" ? "0" : "31536000",
    },
    body,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Failed to write to Vercel Blob (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as { url: string };
  return json.url;
}

function assertWritableEnvironment() {
  if (process.env.VERCEL && !getBlobToken()) {
    throw new Error(
      "BLOB_READ_WRITE_TOKEN is not configured on Vercel. Connect Vercel Blob in Storage settings to save dashboard changes in production.",
    );
  }
}

export async function readProducts(): Promise<RawProduct[]> {
  const token = getBlobToken();
  if (token) {
    const blobData = await readBlobJson<{ data?: RawProduct[] }>(BLOB_PRODUCTS_PATH, token);
    if (blobData && Array.isArray(blobData.data)) {
      return blobData.data;
    }
  }
  const raw = await readFile(PRODUCTS_FILE, "utf8");
  const parsed = JSON.parse(raw) as { data?: RawProduct[] };
  return Array.isArray(parsed.data) ? parsed.data : [];
}

export async function writeProducts(products: RawProduct[]): Promise<void> {
  assertWritableEnvironment();
  const payload = `${JSON.stringify({ data: products }, null, 2)}\n`;
  const token = getBlobToken();
  if (token) {
    await writeBlobData(BLOB_PRODUCTS_PATH, payload, "application/json", token, false);
    return;
  }
  await mkdir(path.dirname(PRODUCTS_FILE), { recursive: true });
  await writeFile(PRODUCTS_FILE, payload, "utf8");
}

function normalizePaymentQrs(raw: Partial<PaymentQrs> | undefined): PaymentQrs {
  return {
    aba: typeof raw?.aba === "string" && raw.aba.trim() ? raw.aba.trim() : DEFAULT_PAYMENT_QRS.aba,
    wing: typeof raw?.wing === "string" && raw.wing.trim() ? raw.wing.trim() : DEFAULT_PAYMENT_QRS.wing,
    ac: typeof raw?.ac === "string" && raw.ac.trim() ? raw.ac.trim() : DEFAULT_PAYMENT_QRS.ac,
  };
}

export async function readMerchandising(): Promise<MerchandisingConfig> {
  const token = getBlobToken();
  if (token) {
    const blobData = await readBlobJson<StoredMerchandisingConfig>(BLOB_MERCH_PATH, token);
    if (blobData) {
      return {
        bestSellers: Array.isArray(blobData.bestSellers) ? blobData.bestSellers : [],
        hiddenProducts: Array.isArray(blobData.hiddenProducts) ? blobData.hiddenProducts : [],
        promotions: Array.isArray(blobData.promotions) ? blobData.promotions : [],
        paymentQrs: normalizePaymentQrs(blobData.paymentQrs),
        heroImages: normalizeHeroImages(blobData.heroImages, blobData.heroImage),
      };
    }
  }
  try {
    const raw = await readFile(MERCH_FILE, "utf8");
    const parsed = JSON.parse(raw) as StoredMerchandisingConfig;
    return {
      bestSellers: Array.isArray(parsed.bestSellers) ? parsed.bestSellers : [],
      hiddenProducts: Array.isArray(parsed.hiddenProducts) ? parsed.hiddenProducts : [],
      promotions: Array.isArray(parsed.promotions) ? parsed.promotions : [],
      paymentQrs: normalizePaymentQrs(parsed.paymentQrs),
      heroImages: normalizeHeroImages(parsed.heroImages, parsed.heroImage),
    };
  } catch {
    return {
      bestSellers: [],
      hiddenProducts: [],
      promotions: [],
      paymentQrs: { ...DEFAULT_PAYMENT_QRS },
      heroImages: [...DEFAULT_HERO_IMAGES],
    };
  }
}

function normalizeHeroImages(value: unknown, legacyValue?: unknown): string[] {
  const images = Array.isArray(value)
    ? value
    : typeof legacyValue === "string"
      ? [legacyValue]
      : DEFAULT_HERO_IMAGES;
  return images
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(
      (item) =>
        item &&
        (item.startsWith("/") || item.startsWith("https://")) &&
        !item.startsWith("//"),
    );
}

export async function writeMerchandising(config: MerchandisingConfig): Promise<void> {
  assertWritableEnvironment();
  const payload = `${JSON.stringify(config, null, 2)}\n`;
  const token = getBlobToken();
  if (token) {
    await writeBlobData(BLOB_MERCH_PATH, payload, "application/json", token, false);
    return;
  }
  await mkdir(path.dirname(MERCH_FILE), { recursive: true });
  await writeFile(MERCH_FILE, payload, "utf8");
}

export async function readStorefrontData(): Promise<StorefrontPayload> {
  const [data, merch] = await Promise.all([readProducts(), readMerchandising()]);
  return { data, ...merch };
}

export async function saveUploadedImage(file: File): Promise<string> {
  assertWritableEnvironment();
  const allowedTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/avif",
  ]);
  if (!allowedTypes.has(file.type)) {
    throw new Error("Only JPG, PNG, WebP, GIF, or AVIF image files are allowed.");
  }
  const maxBytes = 5 * 1024 * 1024;
  if (file.size <= 0 || file.size > maxBytes) {
    throw new Error("Image size must be between 1 byte and 5 MB.");
  }

  const ext = path.extname(file.name).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".webp";
  const safeBase =
    path
      .basename(file.name, path.extname(file.name))
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 40) || "product";

  const bytes = await file.arrayBuffer();
  const token = getBlobToken();
  if (token) {
    return writeBlobData(
      `products/${safeBase}${ext}`,
      bytes,
      file.type || "image/webp",
      token,
      true,
    );
  }

  await mkdir(UPLOADS_DIR, { recursive: true });
  const filename = `${safeBase}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
  await writeFile(path.join(UPLOADS_DIR, filename), Buffer.from(bytes));
  return `/images/uploads/${filename}`;
}

export function validateProductInput(
  raw: Partial<ProductInput>,
  existing: RawProduct[],
  editingCutno?: string,
): { ok: true; product: RawProduct; cutno: string } | { ok: false; error: string } {
  const name = String(raw.name ?? "").trim();
  const style = String(raw.style ?? "").trim();
  const cutno = String(raw.cutno ?? "").trim().replace(/[^a-zA-Z0-9._-]/g, "_");
  const color = String(raw.color ?? "").trim();
  const printno = String(raw.printno ?? "").trim();
  const price = Number(raw.price);
  const stock = Number(raw.stock);
  const images = Array.isArray(raw.images)
    ? raw.images.map((u) => String(u).trim()).filter(Boolean)
    : [];

  if (!name) return { ok: false, error: "Product name is required." };
  if (!style) return { ok: false, error: "Style code is required." };
  if (!cutno) return { ok: false, error: "Cut number is required." };
  if (!color) return { ok: false, error: "Color is required." };
  if (!printno) return { ok: false, error: "Print number / ID is required." };
  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, error: "Unit price must be 0 or a positive number." };
  }
  if (!Number.isFinite(stock) || stock < 0) {
    return { ok: false, error: "Stock must be 0 or a positive number." };
  }
  if (images.length === 0) {
    return { ok: false, error: "At least one product photo is required." };
  }

  const normalizedCutno = cutno.toLowerCase();
  const normalizedEditing = editingCutno?.trim().toLowerCase();
  const duplicate = existing.some((item) => {
    const itemCut = extractCutno(item).toLowerCase();
    return itemCut === normalizedCutno && itemCut !== normalizedEditing;
  });
  if (duplicate) {
    return { ok: false, error: `Cut number "${cutno}" already exists.` };
  }

  const product: RawProduct = {
    name,
    Image: images[0],
    images,
    ID: printno,
    Style: `${style} / ${cutno}`,
    color,
    Price: Math.round(price * 100) / 100,
    total_balance: Math.floor(stock),
  };

  return { ok: true, product, cutno };
}
