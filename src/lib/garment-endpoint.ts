import { NextResponse } from "next/server";
import {
  buildGarmentApiPath,
  buildGarmentPath,
  type GarmentEndpointResponse,
} from "@/lib/products";

const PYTHON_API_URL = process.env.PYTHON_API_URL || "http://127.0.0.1:5000";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
};

export function createOptionsResponse() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * Proxy a cutno / id_print lookup to the Python SQL backend when reachable on the
 * local network, or return a clean pending-network payload so links and callers work
 * before local network data is fetched.
 */
export async function proxyGarmentEndpoint(
  cutno: string,
  idPrint?: string,
): Promise<NextResponse<GarmentEndpointResponse>> {
  const cleanCutno = cutno.trim();
  const cleanIdPrint = idPrint?.trim() || null;
  const endpoint = buildGarmentApiPath(cleanCutno, cleanIdPrint ?? undefined);
  const pageUrl = buildGarmentPath(cleanCutno, cleanIdPrint ?? undefined);
  const links = {
    self: endpoint,
    page: pageUrl,
    cutno: buildGarmentApiPath(cleanCutno),
    collection: "/api/products",
  };

  const target = `${PYTHON_API_URL}${endpoint}`;

  try {
    const res = await fetch(target, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    const body = (await res.json()) as Record<string, unknown>;

    const connected = Boolean(body.connected ?? res.ok);
    const items = Array.isArray(body.items)
      ? (body.items as Record<string, unknown>[])
      : [];
    const data =
      body.data && typeof body.data === "object"
        ? (body.data as Record<string, unknown>)
        : items[0] ?? null;

    if (!connected && res.status === 503) {
      return NextResponse.json(
        {
          ok: true,
          connected: false,
          status: "pending_local_network",
          cutno: cleanCutno,
          id_print: cleanIdPrint,
          count: 0,
          endpoint,
          pageUrl,
          links,
          data: null,
          items: [],
          message:
            "Endpoint ready. Local network SQL data is not fetched yet.",
          detail:
            typeof body.detail === "string"
              ? body.detail
              : typeof body.message === "string"
                ? body.message
                : undefined,
        },
        { status: 200, headers: CORS_HEADERS },
      );
    }

    const statusValue =
      res.status === 404
        ? "not_found"
        : res.ok
          ? "ok"
          : "error";

    return NextResponse.json(
      {
        ok: res.ok || res.status === 404,
        connected,
        status: statusValue,
        cutno: cleanCutno,
        id_print: cleanIdPrint,
        count: typeof body.count === "number" ? body.count : items.length,
        endpoint,
        pageUrl,
        links,
        data,
        items,
        message:
          typeof body.message === "string"
            ? body.message
            : res.status === 404
              ? "No matching records found."
              : "Fetched garment data from SQL backend.",
        detail: typeof body.detail === "string" ? body.detail : undefined,
      },
      { status: res.status === 404 ? 404 : res.ok ? 200 : res.status, headers: CORS_HEADERS },
    );
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Local network backend not reachable";

    return NextResponse.json(
      {
        ok: true,
        connected: false,
        status: "pending_local_network",
        cutno: cleanCutno,
        id_print: cleanIdPrint,
        count: 0,
        endpoint,
        pageUrl,
        links,
        data: null,
        items: [],
        message:
          "Endpoint ready. Local network backend is offline or not connected yet.",
        detail,
      },
      { status: 200, headers: CORS_HEADERS },
    );
  }
}
