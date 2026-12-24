"use client";

import { useEffect, useState } from "react";
import { fetchWf10Data } from "../lib/fetch";

type Product = {
  cutno: string;
  style: string;
  color: string;
  printno: string;
  stock: number | null;
  image: string;
  images: string[];
  unitPrice: number | null;
  photoPriceKey: string;
  photoPrice: number | null;
  photoPriceStatus: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function textValue(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toProduct(value: unknown): Product | null {
  if (!isRecord(value)) return null;

  const imageUrls = Array.isArray(value.images)
    ? value.images
        .filter((image): image is string => typeof image === "string")
        .map((image) => image.trim())
        .filter((image) => image.length > 0)
    : [];
  const image = imageUrls[0] || textValue(value.img);

  return {
    cutno: textValue(value.cutno),
    style: textValue(value.style),
    color: textValue(value.color),
    printno: textValue(value.printno) || "Solid",
    stock: numberValue(value.total_balance),
    image,
    images: imageUrls.length ? imageUrls : image ? [image] : [],
    unitPrice: numberValue(value.unit_price),
    photoPriceKey: textValue(value.photo_price_key).toLowerCase(),
    photoPrice: numberValue(value.photo_price),
    photoPriceStatus: textValue(value.photo_price_status),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "An unexpected error occurred.";
}

function formatStock(value: number | null): string {
  return value === null
    ? "-"
    : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
}

function formatPrice(product: Product): string {
  const price = product.photoPrice ?? product.unitPrice;
  if (price === null) {
    return product.photoPriceStatus === "pending" ? "Reading photo..." : "-";
  }
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(price);
}

function ProductCard({ product }: { product: Product }) {
  const [selectedImage, setSelectedImage] = useState(product.image);
  const selectedImageIndex = product.images.indexOf(selectedImage);
  const image = selectedImageIndex >= 0
    ? selectedImage
    : product.images[0] || product.image;

  function showAdjacentImage(direction: -1 | 1) {
    if (product.images.length < 2) return;
    const currentIndex = selectedImageIndex >= 0 ? selectedImageIndex : 0;
    const nextIndex =
      (currentIndex + direction + product.images.length) % product.images.length;
    setSelectedImage(product.images[nextIndex]);
  }

  return (
    <article
      className="overflow-hidden rounded-xl border border-slate-200 bg-white transition-shadow hover:shadow-md"
    >
      <div className="relative aspect-[3/4] bg-slate-50">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={`${product.style} ${product.color}`.trim()}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">
            {product.photoPriceStatus === "loading" ? "Loading photos..." : "Photo unavailable"}
          </div>
        )}
        {image && (
          <span className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-white/90 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-800 shadow-sm">
            {selectedImageIndex <= 0 ? "Cover" : `Photo ${selectedImageIndex + 1}`}
          </span>
        )}
        {product.images.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => showAdjacentImage(-1)}
              aria-label="Previous product photo"
              className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-sm transition-colors hover:bg-white"
            >
              <span aria-hidden="true" className="text-2xl leading-none">‹</span>
            </button>
            <button
              type="button"
              onClick={() => showAdjacentImage(1)}
              aria-label="Next product photo"
              className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-sm transition-colors hover:bg-white"
            >
              <span aria-hidden="true" className="text-2xl leading-none">›</span>
            </button>
          </>
        )}
        <span
          className={`absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-semibold text-white ${
            product.stock !== null && product.stock > 0
              ? "bg-emerald-700"
              : "bg-slate-500"
          }`}
        >
          {product.stock === null
            ? "Stock unavailable"
            : product.stock > 0
              ? "In Stock"
              : "Out of Stock"}
        </span>
      </div>

      {product.images.length > 1 && (
        <div
          role="group"
          aria-label="Product photos"
          className="flex gap-2 overflow-x-auto border-t border-slate-100 px-3 py-3"
        >
          {product.images.map((imageUrl, imageIndex) => {
            const filename = imageUrl.split("/").pop()?.split(".")[0] ?? `Photo ${imageIndex + 1}`;
            const label = imageIndex === 0 ? "Cover" : `Photo ${imageIndex + 1}`;
            return (
              <button
                key={imageUrl}
                type="button"
                onClick={() => setSelectedImage(imageUrl)}
                aria-label={`Show ${label.toLowerCase()} ${filename}`}
                aria-pressed={image === imageUrl}
                className={`w-20 shrink-0 overflow-hidden rounded-md border bg-slate-50 ${
                  image === imageUrl ? "border-slate-900" : "border-slate-200"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt=""
                  loading="lazy"
                  className="h-16 w-full object-contain"
                />
                <span className="block truncate px-1 pb-1 text-[10px] text-slate-600">
                  {filename}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-2 p-4">
        <p className="font-semibold">( ID : {product.printno} )</p>
        <p className="break-words text-sm text-slate-700">
          <span className="font-medium">Style:</span>{" "}
          {product.style || "-"}
          {product.cutno && ` / ${product.cutno}`}
        </p>
        <p className="break-words text-sm text-slate-700">
          <span className="font-medium">Color:</span> {product.color || "-"}
        </p>
        <p className="text-sm text-slate-600">
          {product.stock === null ? "Stock unavailable" : `${formatStock(product.stock)} PCS`}
        </p>
        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
          <span className="text-sm font-medium text-slate-600">Price</span>
          <span className="text-xl font-semibold tabular-nums">{formatPrice(product)}</span>
        </div>
      </div>
    </article>
  );
}

export default function InventoryTable() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    const loadProducts = async () => {
      try {
        const rows = await fetchWf10Data();
        if (active) {
          setProducts(rows.map(toProduct).filter((product): product is Product => product !== null));
          setLoadError(null);
          setPriceError(null);
        }
      } catch (error) {
        if (active) setLoadError(errorMessage(error));
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadProducts();
    return () => {
      active = false;
    };
  }, [reloadToken]);

  const hasPendingPrices = products.some((product) => product.photoPriceStatus === "pending");

  useEffect(() => {
    if (!hasPendingPrices) return;

    let active = true;
    const updatePrices = async () => {
      try {
        const response = await fetch("/api/photo-prices", { cache: "no-store" });
        const payload: unknown = await response.json();
        if (!response.ok) {
          throw new Error(
            isRecord(payload) && typeof payload.error === "string"
              ? payload.error
              : `Request failed with status ${response.status}.`,
          );
        }
        if (!isRecord(payload)) throw new Error("The photo-price response was invalid.");

        const prices = isRecord(payload.prices) ? payload.prices : {};
        const statuses = isRecord(payload.statuses) ? payload.statuses : {};
        if (active) {
          setProducts((current) =>
            current.map((product) => {
              const status = statuses[product.photoPriceKey];
              return {
                ...product,
                photoPrice: numberValue(prices[product.photoPriceKey]) ?? product.photoPrice,
                photoPriceStatus: typeof status === "string" ? status : product.photoPriceStatus,
              };
            }),
          );
          setPriceError(null);
        }
      } catch (error) {
        if (active) setPriceError(errorMessage(error));
      }
    };

    const interval = window.setInterval(() => void updatePrices(), 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [hasPendingPrices]);

  return (
    <main className="min-h-full bg-slate-50 text-slate-950">
      <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl justify-end px-5 pt-6 sm:px-8">
        <a
          href="https://vulomecocomo-apparel.vercel.app/"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full border border-slate-300 px-5 py-2 text-sm font-medium transition-colors hover:bg-white"
        >
          Profile
        </a>
      </nav>

      <section className="mx-auto max-w-7xl px-5 pb-12 pt-8 sm:px-8 sm:pt-12">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
              Vulomecocomo
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Stock inventory
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Style, print, stock, and prices read from product photos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setReloadToken((token) => token + 1);
            }}
            disabled={loading}
            className="inline-flex h-11 items-center justify-center rounded-full bg-slate-950 px-5 text-sm font-medium text-white transition-opacity hover:opacity-80 disabled:cursor-wait disabled:opacity-50"
          >
            {loading ? "Loading..." : "Refresh data"}
          </button>
        </div>

        {loadError && (
          <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            Could not load inventory: {loadError}
          </div>
        )}
        {priceError && (
          <div role="status" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Photo prices could not be refreshed: {priceError}
          </div>
        )}

        <section className="mt-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="font-semibold">Products</h2>
              <p className="mt-1 text-sm text-slate-500">
                {loading ? "Fetching the latest rows..." : `${products.length} items`}
              </p>
            </div>
            {hasPendingPrices && (
              <span className="text-xs font-medium text-slate-500">Reading photo prices...</span>
            )}
          </div>

          <div className="grid gap-5 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((product, index) => (
              <ProductCard
                key={`${product.cutno}-${product.style}-${product.color}-${index}`}
                product={product}
              />
            ))}
            {!loading && products.length === 0 && !loadError && (
              <p className="col-span-full py-12 text-center text-slate-500">
                No inventory rows were returned.
              </p>
            )}
          </div>
        </section>
      </section>
    </main>
  );
}
