export interface Product {
  style_code: string;
  name: string;
  division?: string;
  category?: string;
  price?: number;
  fabric?: string;
  print_type?: string;
  stock_qty?: number;
  image_url?: string;
}

export interface ProductFilters {
  division?: string;
  category?: string;
  price?: string;
  fabric?: string;
  print?: string;
  stock?: "in" | "out" | "";
  q?: string;
}

export async function fetchProducts(
  filters: ProductFilters = {},
): Promise<Product[]> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }

  const query = params.toString();
  const res = await fetch(`/api/products${query ? `?${query}` : ""}`, {
    cache: "no-store",
  });
  const data = await res.json();

  if (!res.ok) {
    throw new Error(
      data.detail ||
        data.error ||
        "Unable to fetch product data from SQL Server.",
    );
  }

  return Array.isArray(data.products) ? data.products : [];
}

export interface GarmentEndpointLinks {
  self: string;
  page: string;
  cutno: string;
  collection: string;
}

export interface GarmentEndpointResponse {
  ok: boolean;
  connected: boolean;
  status: "ok" | "not_found" | "pending_local_network" | "local_network_unavailable" | "error";
  cutno: string;
  id_print: string | null;
  count: number;
  endpoint: string;
  pageUrl: string;
  links: GarmentEndpointLinks;
  data: Record<string, unknown> | null;
  items: Record<string, unknown>[];
  message: string;
  detail?: string;
}

/** Build the browser page URL for a cutno + Id_print pair, e.g. /103329/05Z5. */
export function buildGarmentPath(cutno: string, idPrint?: string): string {
  const safeCutno = encodeURIComponent(cutno.trim());
  if (!idPrint || !idPrint.trim()) {
    return `/${safeCutno}`;
  }
  return `/${safeCutno}/${encodeURIComponent(idPrint.trim())}`;
}

/** Build the JSON API endpoint URL for a cutno + Id_print pair. */
export function buildGarmentApiPath(cutno: string, idPrint?: string): string {
  return `/api/products${buildGarmentPath(cutno, idPrint)}`;
}

/** Fetch garment data from the cutno / Id_print endpoint first. */
export async function fetchGarmentEndpoint(
  cutno: string,
  idPrint?: string,
): Promise<GarmentEndpointResponse> {
  const endpoint = buildGarmentApiPath(cutno, idPrint);
  const res = await fetch(endpoint, { cache: "no-store" });
  const payload = (await res.json()) as GarmentEndpointResponse;

  if (!res.ok && res.status !== 404) {
    throw new Error(
      payload.detail ||
        payload.message ||
        `Unable to reach endpoint ${endpoint}.`,
    );
  }

  return payload;
}
