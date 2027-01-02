"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  MerchandisingConfig,
  PaymentQrs,
  PromotionRule,
  RawProduct,
} from "@/lib/store-data";

const VAT_PERCENT = 10;
const DEFAULT_HERO_IMAGE = "/images/hero.jpeg";

const DEFAULT_PAYMENT_QRS: PaymentQrs = {
  aba: "/images/payments/qr-aba.png",
  wing: "/images/payments/qr-wing.png",
  ac: "/images/payments/qr-ac.png",
};

const PAYMENT_BANKS: Array<{ id: keyof PaymentQrs; name: string; logoPath: string }> = [
  { id: "aba", name: "ABA Bank", logoPath: "/images/aba.png" },
  { id: "wing", name: "Wing Bank", logoPath: "/images/wing.png" },
  { id: "ac", name: "AC Bank (ACLEDA)", logoPath: "/images/ac.webp" },
];

type FilterTab = "all" | "visible" | "hidden" | "bestseller" | "discounted";
type AdminPage = "products" | "payment" | "hero";

interface HeroDraftImage {
  id: string;
  url: string;
  previewUrl: string;
  file?: File;
}

interface ProductFormState {
  name: string;
  style: string;
  cutno: string;
  color: string;
  printno: string;
  price: string;
  stock: string;
  images: string[];
}

interface DiscountFormState {
  productId: string;
  productName: string;
  discountPercent: string;
  description: string;
  conditions: string;
}

const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-full bg-[#24231f] px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-[#f7f5f0] shadow-sm transition-all duration-150 hover:bg-[#3a3832] hover:shadow active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const btnSecondary =
  "inline-flex items-center justify-center gap-2 rounded-full border border-[#dedbd3] bg-white px-4 py-2 text-[11px] font-medium uppercase tracking-[0.12em] text-[#24231f] transition-all duration-150 hover:border-[#24231f] hover:bg-[#f7f5f0] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const btnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-red-200 bg-red-50/70 px-3.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-red-700 transition-all duration-150 hover:border-red-600 hover:bg-red-600 hover:text-white active:scale-[0.98] disabled:opacity-50";

const inputClass =
  "mt-1.5 w-full rounded-xl border border-[#dedbd3] bg-[#f7f5f0]/60 px-3.5 py-2.5 text-sm text-[#24231f] outline-none transition-colors focus:border-[#24231f] focus:bg-white";

function splitStyle(styleField: string): { style: string; cutno: string } {
  const parts = String(styleField || "")
    .split("/")
    .map((part) => part.trim());
  return {
    style: parts[0] || "",
    cutno: (parts[1] || "").replace(/[^a-zA-Z0-9._-]/g, "_"),
  };
}

function getProductImages(product: RawProduct): string[] {
  if (Array.isArray(product.images) && product.images.length > 0) {
    return product.images.filter(Boolean);
  }
  if (product.Image && !product.Image.startsWith("\\\\")) {
    return [product.Image];
  }
  return [];
}

function withVat(price: number): number {
  return Math.round(price * (100 + VAT_PERCENT) + 1e-6) / 100;
}

function formatMoney(value: number): string {
  return Number.isFinite(value) ? `$${value.toFixed(2)}` : "—";
}

function emptyForm(): ProductFormState {
  return {
    name: "",
    style: "",
    cutno: "",
    color: "",
    printno: "",
    price: "",
    stock: "1",
    images: [],
  };
}

export default function AdminClient({
  initialAuthenticated,
}: {
  initialAuthenticated: boolean;
}) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const [products, setProducts] = useState<RawProduct[]>([]);
  const [merch, setMerch] = useState<MerchandisingConfig>({
    bestSellers: [],
    hiddenProducts: [],
    promotions: [],
    paymentQrs: { ...DEFAULT_PAYMENT_QRS },
    heroImages: [DEFAULT_HERO_IMAGE],
  });
  const [uploadingQr, setUploadingQr] = useState<keyof PaymentQrs | null>(null);
  const [pendingQrFiles, setPendingQrFiles] = useState<Partial<Record<keyof PaymentQrs, File>>>({});
  const [qrPreviews, setQrPreviews] = useState<Partial<Record<keyof PaymentQrs, string>>>({});
  const [heroDraft, setHeroDraft] = useState<HeroDraftImage[]>([]);
  const [savingHero, setSavingHero] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activePage, setActivePage] = useState<AdminPage>("products");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCutno, setEditingCutno] = useState<string | null>(null);
  const [form, setForm] = useState<ProductFormState>(emptyForm());
  const [formError, setFormError] = useState("");
  const [manualImageUrl, setManualImageUrl] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<RawProduct | null>(null);
  const [discountForm, setDiscountForm] = useState<DiscountFormState | null>(null);
  const [discountError, setDiscountError] = useState("");

  const showNotice = useCallback((type: "success" | "error", text: string) => {
    setBanner({ type, text });
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/products", { cache: "no-store" });
      const body = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error(body.error || "Could not load products.");
      }
      setProducts(Array.isArray(body.data) ? body.data : []);
      const heroImages = Array.isArray(body.heroImages)
        ? body.heroImages.filter((image: unknown): image is string => typeof image === "string")
        : typeof body.heroImage === "string"
          ? [body.heroImage]
          : [DEFAULT_HERO_IMAGE];
      setMerch({
        bestSellers: Array.isArray(body.bestSellers) ? body.bestSellers : [],
        hiddenProducts: Array.isArray(body.hiddenProducts) ? body.hiddenProducts : [],
        promotions: Array.isArray(body.promotions) ? body.promotions : [],
        paymentQrs: body.paymentQrs || { ...DEFAULT_PAYMENT_QRS },
        heroImages,
      });
      setHeroDraft(
        heroImages.map((url: string, index: number) => ({
          id: `${url}-${index}`,
          url,
          previewUrl: url,
        })),
      );
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "Failed to load data.");
    } finally {
      setLoading(false);
    }
  }, [showNotice]);

  useEffect(() => {
    if (authenticated) {
      loadData();
    }
  }, [authenticated, loadData]);

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setAuthError("");
    if (!username.trim() || !password.trim()) {
      setAuthError("Please enter both username and password.");
      return;
    }
    setAuthLoading(true);
    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "Login failed.");
      }
      setUsername("");
      setPassword("");
      setAuthenticated(true);
      setMobileMenuOpen(false);
      showNotice("success", "Signed in to admin dashboard.");
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Login failed.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setMobileMenuOpen(false);
    setProducts([]);
    setBanner(null);
  }

  function openAddModal() {
    setEditingCutno(null);
    setForm(emptyForm());
    setFormError("");
    setManualImageUrl("");
    setEditorOpen(true);
  }

  function openEditModal(product: RawProduct) {
    const { style, cutno } = splitStyle(product.Style);
    setEditingCutno(cutno);
    setForm({
      name: product.name || "",
      style,
      cutno,
      color: product.color || "",
      printno: product.ID || "",
      price: String(product.Price ?? ""),
      stock: String(product.total_balance ?? 1),
      images: getProductImages(product),
    });
    setFormError("");
    setManualImageUrl("");
    setEditorOpen(true);
  }

  async function handleUploadFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length === 0) return;

    setUploading(true);
    setFormError("");
    try {
      const data = new FormData();
      for (const file of files) {
        data.append("files", file);
      }
      const res = await fetch("/api/admin/upload", { method: "POST", body: data });
      const body = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error(body.error || "Image upload failed.");
      }
      setForm((prev) => ({
        ...prev,
        images: [...prev.images, ...(Array.isArray(body.urls) ? body.urls : [])],
      }));
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function moveImage(index: number, direction: -1 | 1) {
    setForm((prev) => {
      const next = [...prev.images];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, images: next };
    });
  }

  function removeImage(index: number) {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, idx) => idx !== index),
    }));
  }

  function addManualImage() {
    const url = manualImageUrl.trim();
    if (!url) return;
    if (!url.startsWith("/") && !url.startsWith("http://") && !url.startsWith("https://")) {
      setFormError("Image URL must start with /, http://, or https://.");
      return;
    }
    setFormError("");
    setForm((prev) => ({ ...prev, images: [...prev.images, url] }));
    setManualImageUrl("");
  }

  async function handleSaveProduct(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");

    const name = form.name.trim();
    const style = form.style.trim();
    const cutno = form.cutno.trim().replace(/[^a-zA-Z0-9._-]/g, "_");
    const color = form.color.trim();
    const printno = form.printno.trim();
    const price = Number(form.price);
    const stock = Number(form.stock);

    if (!name) return setFormError("Product name is required.");
    if (!style) return setFormError("Style code is required.");
    if (!cutno) return setFormError("Cut number is required.");
    if (!color) return setFormError("Color is required.");
    if (!printno) return setFormError("Print number / ID is required.");
    if (form.price === "" || !Number.isFinite(price) || price < 0) {
      return setFormError("Unit price must be 0 or a positive number.");
    }
    if (form.stock === "" || !Number.isFinite(stock) || stock < 0) {
      return setFormError("Stock must be 0 or a positive number.");
    }
    if (form.images.length === 0) {
      return setFormError("Please upload at least one product photo.");
    }

    const duplicate = products.some((item) => {
      const existingCut = splitStyle(item.Style).cutno.toLowerCase();
      return (
        existingCut === cutno.toLowerCase() &&
        existingCut !== (editingCutno || "").toLowerCase()
      );
    });
    if (duplicate) {
      return setFormError(`Cut number "${cutno}" already exists.`);
    }

    setSaving(true);
    try {
      const endpoint = editingCutno
        ? `/api/admin/products/${encodeURIComponent(editingCutno)}`
        : "/api/admin/products";
      const method = editingCutno ? "PUT" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          style,
          cutno,
          color,
          printno,
          price,
          stock,
          images: form.images,
        }),
      });
      const body = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error(body.error || "Could not save product.");
      }

      setEditorOpen(false);
      await loadData();
      showNotice(
        "success",
        editingCutno ? `Updated "${name}" (${cutno}).` : `Added "${name}" (${cutno}).`,
      );
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save product.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const { cutno } = splitStyle(deleteTarget.Style);
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(cutno)}`, {
        method: "DELETE",
      });
      const body = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        throw new Error(body.error || "Could not delete product.");
      }
      const deletedName = deleteTarget.name;
      setDeleteTarget(null);
      await loadData();
      showNotice("success", `Deleted "${deletedName}" (${cutno}).`);
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "Could not delete product.");
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  }

  async function saveMerchandising(
    next: MerchandisingConfig,
    successMessage: string,
  ): Promise<boolean> {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/merchandising", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const body = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return false;
      }
      if (!res.ok) {
        throw new Error(body.error || "Could not save merchandising changes.");
      }
      setMerch({
        bestSellers: body.bestSellers || [],
        hiddenProducts: body.hiddenProducts || [],
        promotions: body.promotions || [],
        paymentQrs: body.paymentQrs || { ...DEFAULT_PAYMENT_QRS },
        heroImages: Array.isArray(body.heroImages) ? body.heroImages : next.heroImages,
      });
      showNotice("success", successMessage);
      return true;
    } catch (error) {
      showNotice(
        "error",
        error instanceof Error ? error.message : "Could not update merchandising.",
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  function toggleBestSeller(cutno: string, name: string) {
    const exists = merch.bestSellers.includes(cutno);
    const bestSellers = exists
      ? merch.bestSellers.filter((id) => id !== cutno)
      : [...merch.bestSellers, cutno];
    saveMerchandising(
      { ...merch, bestSellers },
      exists ? `Removed "${name}" from Best Sellers.` : `Marked "${name}" as Best Seller.`,
    );
  }

  function toggleHidden(cutno: string, name: string) {
    const exists = merch.hiddenProducts.includes(cutno);
    const hiddenProducts = exists
      ? merch.hiddenProducts.filter((id) => id !== cutno)
      : [...merch.hiddenProducts, cutno];
    saveMerchandising(
      { ...merch, hiddenProducts },
      exists ? `"${name}" is now visible on the store.` : `"${name}" is now hidden from the store.`,
    );
  }

  function handleSelectQr(
    bankId: keyof PaymentQrs,
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (qrPreviews[bankId]) URL.revokeObjectURL(qrPreviews[bankId]);
    const previewUrl = URL.createObjectURL(file);
    setPendingQrFiles((prev) => ({ ...prev, [bankId]: file }));
    setQrPreviews((prev) => ({ ...prev, [bankId]: previewUrl }));
  }

  async function saveQr(bankId: keyof PaymentQrs, bankName: string) {
    const file = pendingQrFiles[bankId];
    if (!file) return;
    setUploadingQr(bankId);
    try {
      const data = new FormData();
      data.append("files", file);
      const res = await fetch("/api/admin/upload", { method: "POST", body: data });
      const body = await res.json();
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok || !Array.isArray(body.urls) || !body.urls[0]) {
        throw new Error(body.error || "QR upload failed.");
      }
      const nextQrs: PaymentQrs = { ...merch.paymentQrs, [bankId]: body.urls[0] };
      const saved = await saveMerchandising(
        { ...merch, paymentQrs: nextQrs },
        `Updated ${bankName} payment QR.`,
      );
      if (saved) {
        const preview = qrPreviews[bankId];
        if (preview) URL.revokeObjectURL(preview);
        setPendingQrFiles((prev) => {
          const next = { ...prev };
          delete next[bankId];
          return next;
        });
        setQrPreviews((prev) => {
          const next = { ...prev };
          delete next[bankId];
          return next;
        });
      }
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "QR upload failed.");
    } finally {
      setUploadingQr(null);
    }
  }

  function cancelQr(bankId: keyof PaymentQrs) {
    const preview = qrPreviews[bankId];
    if (preview) URL.revokeObjectURL(preview);
    setPendingQrFiles((prev) => {
      const next = { ...prev };
      delete next[bankId];
      return next;
    });
    setQrPreviews((prev) => {
      const next = { ...prev };
      delete next[bankId];
      return next;
    });
  }

  function handleAddHeroFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;

    const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
    const invalid = files.find((file) => !acceptedTypes.has(file.type) || file.size > 5 * 1024 * 1024);
    if (invalid) {
      showNotice("error", "Hero images must be JPG, PNG, WebP, GIF, or AVIF and no larger than 5 MB.");
      return;
    }
    const additions = files.map((file, index) => {
      const previewUrl = URL.createObjectURL(file);
      return {
        id: `${Date.now()}-${index}-${file.name}`,
        url: "",
        previewUrl,
        file,
      };
    });
    setHeroDraft((prev) => [...prev, ...additions]);
  }

  function replaceHeroImage(index: number, event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
    if (!acceptedTypes.has(file.type) || file.size > 5 * 1024 * 1024) {
      showNotice("error", "Hero images must be JPG, PNG, WebP, GIF, or AVIF and no larger than 5 MB.");
      return;
    }
    const previous = heroDraft[index];
    if (previous?.file) URL.revokeObjectURL(previous.previewUrl);
    const previewUrl = URL.createObjectURL(file);
    setHeroDraft((prev) =>
      prev.map((item, currentIndex) =>
        currentIndex === index ? { ...item, url: "", previewUrl, file } : item,
      ),
    );
  }

  function moveHeroImage(index: number, direction: -1 | 1) {
    setHeroDraft((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeHeroImage(index: number) {
    const item = heroDraft[index];
    if (item?.file) URL.revokeObjectURL(item.previewUrl);
    setHeroDraft((prev) => prev.filter((_, currentIndex) => currentIndex !== index));
  }

  async function saveHeroImages() {
    setSavingHero(true);
    try {
      const files = heroDraft.filter((item): item is HeroDraftImage & { file: File } => Boolean(item.file));
      let uploadedUrls: string[] = [];
      if (files.length) {
        const data = new FormData();
        files.forEach((item) => data.append("files", item.file));
        const res = await fetch("/api/admin/upload", { method: "POST", body: data });
        const body = await res.json();
        if (res.status === 401) {
          setAuthenticated(false);
          return;
        }
        if (!res.ok || !Array.isArray(body.urls) || body.urls.length !== files.length) {
          throw new Error(body.error || "One or more hero images could not be uploaded.");
        }
        uploadedUrls = body.urls;
      }

      let uploadIndex = 0;
      const heroImages = heroDraft.map((item) => (item.file ? uploadedUrls[uploadIndex++] : item.url));
      const saved = await saveMerchandising(
        { ...merch, heroImages },
        "Saved homepage hero images.",
      );
      if (saved) {
        heroDraft.forEach((item) => {
          if (item.file) URL.revokeObjectURL(item.previewUrl);
        });
        setHeroDraft(
          heroImages.map((url, index) => ({
            id: `${url}-${Date.now()}-${index}`,
            url,
            previewUrl: url,
          })),
        );
      }
    } catch (error) {
      showNotice("error", error instanceof Error ? error.message : "Could not save hero images.");
    } finally {
      setSavingHero(false);
    }
  }

  function openDiscountModal(product: RawProduct) {
    const { cutno } = splitStyle(product.Style);
    const existing = merch.promotions.find((p) => p.productId === cutno);
    setDiscountError("");
    setDiscountForm({
      productId: cutno,
      productName: product.name,
      discountPercent: existing ? String(existing.discountPercent) : "",
      description:
        existing?.description ||
        "Explore this selected style at a special price while this offer is available.",
      conditions: existing?.conditions || "Valid for the selected product only.",
    });
  }

  async function handleSaveDiscount(event: React.FormEvent) {
    event.preventDefault();
    if (!discountForm) return;
    setDiscountError("");

    const percent = discountForm.discountPercent === "" ? 0 : Number(discountForm.discountPercent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setDiscountError("Discount percent must be between 0 and 100.");
      return;
    }

    const others = merch.promotions.filter((p) => p.productId !== discountForm.productId);
    const promotions: PromotionRule[] =
      percent > 0
        ? [
            ...others,
            {
              productId: discountForm.productId,
              discountPercent: Math.round(percent * 100) / 100,
              description: discountForm.description.trim(),
              conditions: discountForm.conditions.trim(),
            },
          ]
        : others;

    await saveMerchandising(
      { ...merch, promotions },
      percent > 0
        ? `Set ${percent}% discount for "${discountForm.productName}".`
        : `Removed discount from "${discountForm.productName}".`,
    );
    setDiscountForm(null);
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((item) => {
      const { style, cutno } = splitStyle(item.Style);
      const isHidden = merch.hiddenProducts.includes(cutno);
      const isBestSeller = merch.bestSellers.includes(cutno);
      const isDiscounted = merch.promotions.some((p) => p.productId === cutno);

      if (activeTab === "visible" && isHidden) return false;
      if (activeTab === "hidden" && !isHidden) return false;
      if (activeTab === "bestseller" && !isBestSeller) return false;
      if (activeTab === "discounted" && !isDiscounted) return false;

      if (!q) return true;
      return `${item.name} ${style} ${cutno} ${item.color} ${item.ID}`
        .toLowerCase()
        .includes(q);
    });
  }, [products, merch, search, activeTab]);

  const stats = useMemo(() => {
    const cutnos = new Set(products.map((p) => splitStyle(p.Style).cutno));
    const hiddenCount = [...cutnos].filter((id) => merch.hiddenProducts.includes(id)).length;
    const bestCount = [...cutnos].filter((id) => merch.bestSellers.includes(id)).length;
    const discountCount = [...cutnos].filter((id) =>
      merch.promotions.some((promo) => promo.productId === id),
    ).length;
    return {
      total: products.length,
      visible: products.length - hiddenCount,
      hidden: hiddenCount,
      bestSellers: bestCount,
      discounted: discountCount,
    };
  }, [products, merch]);

  if (!authenticated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f5f0] px-4 py-12 text-[#24231f]">
        <div className="w-full max-w-md rounded-3xl border border-[#dedbd3] bg-white p-8 shadow-lg sm:p-10">
          <div className="flex items-center gap-3.5">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#24231f] font-serif text-sm font-semibold text-white shadow-sm">
              VC
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#24231f]">
                Vulomecocomo
              </p>
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#777b62]">
                Admin Studio
              </p>
            </div>
          </div>

          <h1 className="mt-8 font-serif text-3xl tracking-tight text-[#24231f]">
            Welcome back
          </h1>
          <p className="mt-2 text-xs leading-5 text-[#77766f]">
            Sign in with your admin credentials to manage products, photos, discounts, and payment QRs.
          </p>

          {authError && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              {authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-username"
                className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]"
              >
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]"
              >
                Password
              </label>
              <div className="mt-1.5 flex items-center rounded-xl border border-[#dedbd3] bg-[#f7f5f0]/60 transition-colors focus-within:border-[#24231f] focus-within:bg-white">
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  className="w-full bg-transparent px-3.5 py-2.5 text-sm text-[#24231f] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="mr-1.5 rounded-full px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#77766f] transition-colors hover:bg-[#e9e5dc] hover:text-[#24231f]"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className={`${btnPrimary} mt-2 w-full py-3.5`}
            >
              {authLoading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <div className="mt-6 border-t border-[#dedbd3] pt-5 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-[#77766f] transition-colors hover:text-[#24231f]"
            >
              ← Back to storefront
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const pageTitle: Record<AdminPage, string> = {
    products: "Products",
    payment: "Payment QR",
    hero: "Hero Images",
  };

  function navigateTo(page: AdminPage) {
    setActivePage(page);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen bg-[#f7f5f0] text-[#24231f]">
      {mobileMenuOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close admin menu"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#dedbd3] bg-white px-4 py-5 shadow-sm transition-transform lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-3 border-b border-[#dedbd3] px-2 pb-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#24231f] font-serif text-xs font-semibold text-white">
            VC
          </span>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em]">
              Vulomecocomo
            </p>
            <p className="text-[10px] uppercase tracking-[0.16em] text-[#777b62]">
              Admin Studio
            </p>
          </div>
        </div>

        <nav className="mt-5 space-y-1" aria-label="Admin pages">
          {(
            [
              ["products", "Products"],
              ["payment", "Payment QR"],
              ["hero", "Hero Images"],
            ] as const
          ).map(([page, label]) => (
            <button
              key={page}
              type="button"
              onClick={() => navigateTo(page)}
              aria-current={activePage === page ? "page" : undefined}
              className={`flex w-full items-center rounded-xl px-3.5 py-3 text-left text-xs font-medium transition-colors ${
                activePage === page
                  ? "bg-[#24231f] text-[#f7f5f0]"
                  : "text-[#77766f] hover:bg-[#f7f5f0] hover:text-[#24231f]"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="mt-auto border-t border-[#dedbd3] pt-4">
          <button type="button" onClick={handleLogout} className={`${btnSecondary} w-full`}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="min-h-screen lg:ml-64">
        <header className="sticky top-0 z-30 border-b border-[#dedbd3]/80 bg-[#f7f5f0]/90 backdrop-blur-md">
          <div className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#dedbd3] bg-white text-lg lg:hidden"
                aria-label="Open admin menu"
                aria-expanded={mobileMenuOpen}
              >
                ☰
              </button>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-[#777b62]">
                  Admin Studio
                </p>
                <h1 className="truncate font-serif text-xl sm:text-2xl">{pageTitle[activePage]}</h1>
              </div>
            </div>
            <Link href="/" className={btnSecondary}>
              View Store
            </Link>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-4 py-7 sm:px-8">
          {banner && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-4 rounded-2xl border px-5 py-3.5 text-xs shadow-xs ${
                banner.type === "success"
                  ? "border-[#777b62]/30 bg-[#e9e5dc] text-[#24231f]"
                  : "border-red-200 bg-red-50 text-red-800"
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="rounded-full px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] hover:bg-black/5"
              >
                Dismiss
              </button>
            </div>
          )}

          {activePage === "products" && (
            <>
            <section>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#777b62]">
              Catalog & Merchandising
            </p>
            <h1 className="mt-1 font-serif text-3xl tracking-tight sm:text-4xl">
              Product Management
            </h1>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={openAddModal} className={btnPrimary}>
              + Add Product
            </button>
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: "Total Products", value: stats.total },
            { label: "Visible", value: stats.visible },
            { label: "Hidden", value: stats.hidden },
            { label: "Best Sellers", value: stats.bestSellers },
            { label: "On Discount", value: stats.discounted },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-[#dedbd3]/80 bg-white px-5 py-4 shadow-xs"
            >
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                {stat.label}
              </p>
              <p className="mt-1.5 font-serif text-2xl">{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Search & Filter Tabs */}
        <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-[#dedbd3]/80 bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
          <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-[#f7f5f0] p-1">
            {(
              [
                ["all", "All"],
                ["visible", "Visible"],
                ["hidden", "Hidden"],
                ["bestseller", "Best Sellers"],
                ["discounted", "Discounted"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`rounded-full px-4 py-1.5 text-[10px] font-medium uppercase tracking-[0.14em] transition-all ${
                  activeTab === key
                    ? "bg-[#24231f] text-white shadow-xs"
                    : "text-[#77766f] hover:text-[#24231f]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="lg:w-80">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, style, cutno, color..."
              className="w-full rounded-full border border-[#dedbd3] bg-[#f7f5f0]/70 px-4 py-2 text-xs text-[#24231f] outline-none transition-colors focus:border-[#24231f] focus:bg-white"
            />
          </div>
        </div>

        {/* Product List */}
        {loading ? (
          <div className="mt-6 rounded-2xl border border-[#dedbd3] bg-white p-12 text-center text-xs text-[#77766f]">
            Loading products...
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-[#dedbd3] bg-white p-12 text-center text-xs text-[#77766f]">
            No products match your search or filter.
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="mt-4 grid gap-3 lg:hidden">
              {filteredProducts.map((product) => {
                const { style, cutno } = splitStyle(product.Style);
                const imgs = getProductImages(product);
                const isHidden = merch.hiddenProducts.includes(cutno);
                const isBest = merch.bestSellers.includes(cutno);
                const promo = merch.promotions.find((p) => p.productId === cutno);
                const stock = Number(product.total_balance ?? 1);

                return (
                  <article
                    key={`${cutno}-${product.name}`}
                    className={`rounded-2xl border border-[#dedbd3]/80 bg-white p-4 shadow-xs ${
                      isHidden ? "opacity-70" : ""
                    }`}
                  >
                    <div className="flex gap-3.5">
                      <img
                        src={imgs[0] || "/favicon.svg"}
                        alt={product.name}
                        className="h-24 w-20 shrink-0 rounded-xl bg-[#e9e5dc] object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap gap-1.5">
                          {isBest && (
                            <span className="rounded-full bg-[#24231f] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-white">
                              Best Seller
                            </span>
                          )}
                          {promo && (
                            <span className="rounded-full bg-red-700 px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-white">
                              -{promo.discountPercent}% OFF
                            </span>
                          )}
                          {isHidden && (
                            <span className="rounded-full bg-[#e9e5dc] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-[#77766f]">
                              Hidden
                            </span>
                          )}
                        </div>
                        <h2 className="mt-1.5 truncate text-sm font-medium">{product.name}</h2>
                        <p className="mt-0.5 text-[11px] text-[#77766f]">
                          {style} / {cutno} · {product.color}
                        </p>
                        <p className="mt-0.5 text-[10px] text-[#77766f]">
                          ID: {product.ID || "—"} · Photos: {imgs.length}
                        </p>
                        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
                          <span>
                            Before VAT: <strong>{formatMoney(product.Price)}</strong>
                          </span>
                          <span className="text-red-700">
                            With VAT: <strong>{formatMoney(withVat(product.Price))}</strong>
                          </span>
                          <span className="text-[#77766f]">Stock: {stock}</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[#dedbd3]/70 pt-3">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => toggleBestSeller(cutno, product.name)}
                        className={`rounded-full border px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider transition-all ${
                          isBest
                            ? "border-[#24231f] bg-[#24231f] text-white"
                            : "border-[#dedbd3] bg-[#f7f5f0]/70 text-[#24231f]"
                        }`}
                      >
                        {isBest ? "★ Best Seller" : "☆ Best Seller"}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => openDiscountModal(product)}
                        className={`rounded-full border px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider transition-all ${
                          promo
                            ? "border-red-700 bg-red-700 text-white"
                            : "border-[#dedbd3] bg-[#f7f5f0]/70 text-[#24231f]"
                        }`}
                      >
                        {promo ? `-${promo.discountPercent}% OFF` : "Discount"}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => toggleHidden(cutno, product.name)}
                        className="rounded-full border border-[#dedbd3] bg-[#f7f5f0]/70 px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[#24231f]"
                      >
                        {isHidden ? "Unhide" : "Hide"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(product)}
                        className="rounded-full border border-[#24231f] bg-white px-3.5 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[#24231f]"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(product)}
                        className={btnDanger}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-[#dedbd3]/80 bg-white shadow-xs lg:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#dedbd3] bg-[#f7f5f0]/80 text-[10px] uppercase tracking-[0.16em] text-[#77766f]">
                    <th className="px-5 py-3.5 font-medium">Product</th>
                    <th className="px-4 py-3.5 font-medium">Style / CutNo</th>
                    <th className="px-4 py-3.5 font-medium">Price (Pre-VAT / +10%)</th>
                    <th className="px-4 py-3.5 font-medium">Stock</th>
                    <th className="px-4 py-3.5 font-medium">Merchandising</th>
                    <th className="px-5 py-3.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dedbd3]/70">
                  {filteredProducts.map((product) => {
                    const { style, cutno } = splitStyle(product.Style);
                    const imgs = getProductImages(product);
                    const isHidden = merch.hiddenProducts.includes(cutno);
                    const isBest = merch.bestSellers.includes(cutno);
                    const promo = merch.promotions.find((p) => p.productId === cutno);
                    const stock = Number(product.total_balance ?? 1);

                    return (
                      <tr
                        key={`${cutno}-${product.name}`}
                        className={`transition-colors hover:bg-[#f7f5f0]/60 ${
                          isHidden ? "opacity-65" : ""
                        }`}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3.5">
                            <img
                              src={imgs[0] || "/favicon.svg"}
                              alt={product.name}
                              className="h-16 w-12 shrink-0 rounded-xl bg-[#e9e5dc] object-cover"
                            />
                            <div>
                              <p className="font-medium text-[#24231f]">{product.name}</p>
                              <p className="mt-0.5 text-[11px] text-[#77766f]">
                                ID: {product.ID || "—"} · {imgs.length} photo
                                {imgs.length === 1 ? "" : "s"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium">
                            {style} / {cutno}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#77766f]">{product.color}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p>{formatMoney(product.Price)}</p>
                          <p className="mt-0.5 text-[11px] font-medium text-red-700">
                            {formatMoney(withVat(product.Price))} w/ VAT
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-block rounded-full px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider ${
                              stock > 0
                                ? "bg-[#e9e5dc] text-[#24231f]"
                                : "bg-red-50 text-red-700"
                            }`}
                          >
                            {stock} pcs
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => toggleBestSeller(cutno, product.name)}
                              className={`rounded-full border px-3 py-1 text-[10px] font-medium uppercase tracking-wider transition-all ${
                                isBest
                                  ? "border-[#24231f] bg-[#24231f] text-white"
                                  : "border-[#dedbd3] bg-white text-[#77766f] hover:border-[#24231f] hover:text-[#24231f]"
                              }`}
                            >
                              {isBest ? "★ Best Seller" : "Best Seller"}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => openDiscountModal(product)}
                              className={`rounded-full border px-3 py-1 text-[10px] font-medium uppercase tracking-wider transition-all ${
                                promo
                                  ? "border-red-700 bg-red-700 text-white"
                                  : "border-[#dedbd3] bg-white text-[#77766f] hover:border-[#24231f] hover:text-[#24231f]"
                              }`}
                            >
                              {promo ? `-${promo.discountPercent}% OFF` : "Discount"}
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => toggleHidden(cutno, product.name)}
                              className={`rounded-full border px-3 py-1 text-[10px] font-medium uppercase tracking-wider transition-all ${
                                isHidden
                                  ? "border-[#777b62] bg-[#777b62] text-white"
                                  : "border-[#dedbd3] bg-white text-[#77766f] hover:border-[#24231f] hover:text-[#24231f]"
                              }`}
                            >
                              {isHidden ? "Hidden" : "Visible"}
                            </button>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="inline-flex gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(product)}
                              className="rounded-full border border-[#24231f] bg-white px-3.5 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[#24231f] transition-all hover:bg-[#24231f] hover:text-white active:scale-[0.98]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(product)}
                              className={btnDanger}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Add / Edit Product Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#dedbd3] bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4 border-b border-[#dedbd3] pb-4">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[#777b62]">
                  {editingCutno ? "Edit Product" : "New Product"}
                </p>
                <h2 className="mt-1 font-serif text-2xl">
                  {editingCutno ? `Update ${editingCutno}` : "Add a product"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f7f5f0] text-sm text-[#77766f] transition-colors hover:bg-[#e9e5dc] hover:text-[#24231f]"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveProduct} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Product Name *
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Espresso & Ivory Floral Tunic"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Style Code *
                  </label>
                  <input
                    type="text"
                    value={form.style}
                    onChange={(e) => setForm({ ...form, style: e.target.value })}
                    placeholder="e.g. 6DY7A0293094C"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Cut Number *
                  </label>
                  <input
                    type="text"
                    value={form.cutno}
                    onChange={(e) => setForm({ ...form, cutno: e.target.value })}
                    placeholder="e.g. 105185"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Color *
                  </label>
                  <input
                    type="text"
                    value={form.color}
                    onChange={(e) => setForm({ ...form, color: e.target.value })}
                    placeholder="e.g. WHTASP-COFEB"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Print Number / ID *
                  </label>
                  <input
                    type="text"
                    value={form.printno}
                    onChange={(e) => setForm({ ...form, printno: e.target.value })}
                    placeholder="e.g. 00-0000-1553312"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Unit Price (Before {VAT_PERCENT}% VAT) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="e.g. 5.75"
                    className={inputClass}
                  />
                  {form.price !== "" &&
                    Number.isFinite(Number(form.price)) &&
                    Number(form.price) >= 0 && (
                      <p className="mt-1.5 text-[11px] font-medium text-red-700">
                        Storefront price with {VAT_PERCENT}% VAT:{" "}
                        {formatMoney(withVat(Number(form.price)))}
                      </p>
                    )}
                </div>

                <div>
                  <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                    Stock (pcs) *
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    placeholder="e.g. 10"
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Images */}
              <div className="border-t border-[#dedbd3] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                      Product Photos * ({form.images.length})
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#77766f]">
                      Photo 1: Front · Photo 2: Back (hover) · Photo 3: Left · Photo 4: Right.
                    </p>
                  </div>
                  <label className={`${btnPrimary} cursor-pointer px-4 py-2 text-[10px]`}>
                    {uploading ? "Uploading..." : "+ Upload Photos"}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={uploading}
                      onChange={handleUploadFiles}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={manualImageUrl}
                    onChange={(e) => setManualImageUrl(e.target.value)}
                    placeholder="Or paste an image path/URL (e.g. /images/105185-1.webp)"
                    className="flex-1 rounded-full border border-[#dedbd3] bg-[#f7f5f0]/60 px-4 py-2 text-xs outline-none transition-colors focus:border-[#24231f] focus:bg-white"
                  />
                  <button type="button" onClick={addManualImage} className={btnSecondary}>
                    Add URL
                  </button>
                </div>

                {form.images.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {form.images.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className="rounded-2xl border border-[#dedbd3] bg-[#f7f5f0]/50 p-2"
                      >
                        <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-[#e9e5dc]">
                          <img
                            src={url}
                            alt={`Photo ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute left-1.5 top-1.5 rounded-full bg-[#24231f] px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-wider text-white">
                            {idx === 0
                              ? "1 · Front"
                              : idx === 1
                                ? "2 · Back"
                                : idx === 2
                                  ? "3 · Left"
                                  : idx === 3
                                    ? "4 · Right"
                                    : `#${idx + 1}`}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-1 text-[10px]">
                          <div className="flex gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveImage(idx, -1)}
                              className="rounded-full border border-[#dedbd3] bg-white px-2.5 py-0.5 disabled:opacity-30"
                              title="Move left"
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              disabled={idx === form.images.length - 1}
                              onClick={() => moveImage(idx, 1)}
                              className="rounded-full border border-[#dedbd3] bg-white px-2.5 py-0.5 disabled:opacity-30"
                              title="Move right"
                            >
                              →
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeImage(idx)}
                            className="rounded-full px-2 py-0.5 text-red-700 hover:bg-red-50"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2.5 border-t border-[#dedbd3] pt-4">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className={btnSecondary}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className={btnPrimary}
                >
                  {saving ? "Saving..." : editingCutno ? "Save Changes" : "Create Product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#dedbd3] bg-white p-6 shadow-2xl">
            <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-red-700">
              Confirm Delete
            </p>
            <h2 className="mt-1 font-serif text-2xl">Delete this product?</h2>
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-[#dedbd3] bg-[#f7f5f0]/60 p-3">
              <img
                src={getProductImages(deleteTarget)[0] || "/favicon.svg"}
                alt={deleteTarget.name}
                className="h-14 w-11 rounded-xl bg-[#e9e5dc] object-cover"
              />
              <div className="text-xs">
                <p className="font-medium">{deleteTarget.name}</p>
                <p className="mt-0.5 text-[#77766f]">{deleteTarget.Style}</p>
              </div>
            </div>
            <p className="mt-3 text-xs leading-5 text-[#77766f]">
              This will remove the product from the storefront catalog.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className={btnSecondary}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={confirmDelete}
                className="rounded-full bg-red-700 px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-white shadow-sm transition-all hover:bg-red-800 active:scale-[0.98] disabled:opacity-50"
              >
                {saving ? "Deleting..." : "Yes, Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discount Modal */}
      {discountForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#dedbd3] bg-white p-6 shadow-2xl">
            <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[#777b62]">
              Promotion
            </p>
            <h2 className="mt-1 font-serif text-2xl">{discountForm.productName}</h2>

            {discountError && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {discountError}
              </div>
            )}

            <form onSubmit={handleSaveDiscount} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                  Discount Percent (0 to remove)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={discountForm.discountPercent}
                  onChange={(e) =>
                    setDiscountForm({ ...discountForm, discountPercent: e.target.value })
                  }
                  placeholder="e.g. 30"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={discountForm.description}
                  onChange={(e) =>
                    setDiscountForm({ ...discountForm, description: e.target.value })
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium uppercase tracking-[0.16em] text-[#77766f]">
                  Conditions
                </label>
                <input
                  type="text"
                  value={discountForm.conditions}
                  onChange={(e) =>
                    setDiscountForm({ ...discountForm, conditions: e.target.value })
                  }
                  className={inputClass}
                />
              </div>
              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDiscountForm(null)}
                  className={btnSecondary}
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={btnPrimary}>
                  {saving ? "Saving..." : "Save Discount"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

            </>
          )}

          {activePage === "payment" && (
            <section>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#777b62]">
                  Checkout
                </p>
                <h2 className="mt-1 font-serif text-3xl tracking-tight sm:text-4xl">
                  Payment QR
                </h2>
                <p className="mt-2 text-xs leading-5 text-[#77766f]">
                  Select a replacement to preview it, then save when it looks right.
                </p>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {PAYMENT_BANKS.map((bank) => {
                  const qrUrl = qrPreviews[bank.id] || merch.paymentQrs[bank.id];
                  const hasPending = Boolean(pendingQrFiles[bank.id]);
                  return (
                    <article
                      key={bank.id}
                      className="rounded-2xl border border-[#dedbd3]/80 bg-white p-4 shadow-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <img
                          src={bank.logoPath}
                          alt=""
                          className="h-7 w-7 rounded-md object-contain"
                        />
                        <h3 className="text-sm font-medium">{bank.name}</h3>
                      </div>
                      <div className="mt-4 flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-[#dedbd3] bg-white p-3">
                        <img
                          src={qrUrl}
                          alt={`${bank.name} payment QR preview`}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      {hasPending && (
                        <p className="mt-2 text-[11px] text-[#777b62]">
                          Preview only — not saved yet.
                        </p>
                      )}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <label className={`${btnSecondary} flex-1 cursor-pointer`}>
                          {hasPending ? "Choose Another" : "Upload QR"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                            disabled={uploadingQr !== null || saving}
                            onChange={(event) => handleSelectQr(bank.id, event)}
                            className="hidden"
                          />
                        </label>
                        {hasPending && (
                          <>
                            <button
                              type="button"
                              disabled={uploadingQr === bank.id || saving}
                              onClick={() => cancelQr(bank.id)}
                              className={btnSecondary}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={uploadingQr === bank.id || saving}
                              onClick={() => saveQr(bank.id, bank.name)}
                              className={btnPrimary}
                            >
                              {uploadingQr === bank.id ? "Saving..." : "Save QR"}
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {activePage === "hero" && (
            <section>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#777b62]">
                    Storefront
                  </p>
                  <h2 className="mt-1 font-serif text-3xl tracking-tight sm:text-4xl">
                    Hero Images
                  </h2>
                  <p className="mt-2 max-w-2xl text-xs leading-5 text-[#77766f]">
                    Reorder the slides, replace or remove images, then save. The storefront rotates
                    through them in this order.
                  </p>
                </div>
                <label className={`${btnPrimary} cursor-pointer`}>
                  + Add Hero Images
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    multiple
                    disabled={savingHero || saving}
                    onChange={handleAddHeroFiles}
                    className="hidden"
                  />
                </label>
              </div>

              {heroDraft.length === 0 ? (
                <div className="mt-6 rounded-2xl border border-dashed border-[#dedbd3] bg-white p-10 text-center">
                  <p className="font-serif text-xl">No hero images selected</p>
                  <p className="mt-2 text-xs text-[#77766f]">
                    Add one or more images to show a hero banner on the home page.
                  </p>
                </div>
              ) : (
                <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {heroDraft.map((item, index) => (
                    <article
                      key={item.id}
                      className="overflow-hidden rounded-2xl border border-[#dedbd3]/80 bg-white p-3 shadow-xs"
                    >
                      <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-[#e9e5dc]">
                        <img
                          src={item.previewUrl}
                          alt={`Hero slide ${index + 1} preview`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute left-2 top-2 rounded-full bg-[#24231f] px-3 py-1 text-[9px] font-medium uppercase tracking-wider text-white">
                          Slide {index + 1}
                        </span>
                        {item.file && (
                          <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-3 py-1 text-[9px] font-medium uppercase tracking-wider">
                            Not saved
                          </span>
                        )}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={index === 0 || savingHero}
                            onClick={() => moveHeroImage(index, -1)}
                            className="rounded-full border border-[#dedbd3] bg-white px-3 py-1 text-xs disabled:opacity-30"
                            aria-label={`Move slide ${index + 1} earlier`}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            disabled={index === heroDraft.length - 1 || savingHero}
                            onClick={() => moveHeroImage(index, 1)}
                            className="rounded-full border border-[#dedbd3] bg-white px-3 py-1 text-xs disabled:opacity-30"
                            aria-label={`Move slide ${index + 1} later`}
                          >
                            →
                          </button>
                        </div>
                        <div className="flex gap-1.5">
                          <label className={`${btnSecondary} cursor-pointer px-3 py-1.5 text-[9px]`}>
                            Replace
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                              disabled={savingHero || saving}
                              onChange={(event) => replaceHeroImage(index, event)}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={savingHero}
                            onClick={() => removeHeroImage(index)}
                            className={btnDanger}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  disabled={savingHero || saving}
                  onClick={saveHeroImages}
                  className={btnPrimary}
                >
                  {savingHero ? "Saving Hero Images..." : "Save Hero Images"}
                </button>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}