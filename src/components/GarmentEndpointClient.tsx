"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  buildGarmentApiPath,
  buildGarmentPath,
  fetchGarmentEndpoint,
  type GarmentEndpointResponse,
} from "@/lib/products";

interface GarmentEndpointClientProps {
  cutno: string;
  idPrint?: string;
}

function getStringField(
  row: Record<string, unknown> | null,
  keys: string[],
): string {
  if (!row) return "";
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number") return String(val);
  }
  return "";
}

const subscribeNoop = () => () => {};
const getClientOrigin = () => window.location.origin;
const getServerOrigin = () => "http://localhost:3000";

export function GarmentEndpointClient({
  cutno,
  idPrint,
}: GarmentEndpointClientProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [payload, setPayload] = useState<GarmentEndpointResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nextCutno, setNextCutno] = useState(cutno);
  const [nextIdPrint, setNextIdPrint] = useState(idPrint ?? "");
  const [refreshTick, setRefreshTick] = useState(0);
  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOrigin,
    getServerOrigin,
  );

  // Support hash format like /103329#/05Z5 by redirecting to /103329/05Z5.
  useEffect(() => {
    if (!idPrint && typeof window !== "undefined") {
      const hash = window.location.hash.replace(/^#\/?/, "").trim();
      if (hash) {
        router.replace(buildGarmentPath(cutno, hash));
      }
    }
  }, [cutno, idPrint, router]);

  useEffect(() => {
    let active = true;

    fetchGarmentEndpoint(cutno, idPrint)
      .then((res) => {
        if (!active) return;
        setPayload(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to fetch garment endpoint.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cutno, idPrint, refreshTick]);

  const handleRefresh = () => {
    setLoading(true);
    setError(null);
    setRefreshTick((tick) => tick + 1);
  };

  const pagePath = useMemo(
    () => buildGarmentPath(cutno, idPrint),
    [cutno, idPrint],
  );
  const apiPath = useMemo(
    () => buildGarmentApiPath(cutno, idPrint),
    [cutno, idPrint],
  );
  const cutnoApiPath = useMemo(() => buildGarmentApiPath(cutno), [cutno]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleNavigate = (event: React.FormEvent) => {
    event.preventDefault();
    if (!nextCutno.trim()) return;
    router.push(buildGarmentPath(nextCutno.trim(), nextIdPrint.trim() || undefined));
  };

  const primaryRow = payload?.data ?? null;
  const imageSrc = getStringField(primaryRow, ["image_url", "img", "image"]);
  const styleLabel = getStringField(primaryRow, [
    "name",
    "style",
    "style_code",
    "id_print",
  ]);
  const colorLabel = getStringField(primaryRow, ["color", "colour"]);
  const stockLabel = getStringField(primaryRow, [
    "total_balance",
    "stock_qty",
    "balance",
  ]);

  return (
    <div className="min-h-screen bg-[#f7f5f0] text-[#24231f]">
      <header className="sticky top-0 z-20 border-b border-black/10 bg-[#f7f5f0]/95 backdrop-blur">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-5 md:px-10">
          <Link
            href="/"
            className="flex items-center gap-3 text-sm tracking-[0.14em]"
          >
            <span className="font-serif text-base">VOLUMECOCOMO</span>
            <span className="text-[10px] uppercase tracking-[0.22em] text-stone-600">
              FASHION
            </span>
          </Link>
          <div className="flex items-center gap-4 text-xs uppercase tracking-[0.14em]">
            <Link
              href="/"
              className="border border-[#24231f] px-4 py-2 transition-colors hover:bg-[#24231f] hover:text-[#f7f5f0]"
            >
              Back to Collection
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10 md:px-10 md:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#dedbd3] pb-6">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#777b62]">
              Garment Link Endpoint
            </p>
            <h1 className="mt-2 font-serif text-3xl tracking-tight md:text-4xl">
              Cut No: <span className="font-mono">{cutno}</span>
              {idPrint ? (
                <>
                  {" "}
                  <span className="text-stone-400">/</span> Id Print:{" "}
                  <span className="font-mono">{idPrint}</span>
                </>
              ) : null}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] uppercase tracking-[0.14em] ${
                loading
                  ? "border-stone-300 bg-white text-stone-600"
                  : payload?.connected && payload.data
                    ? "border-emerald-700/30 bg-emerald-50 text-emerald-800"
                    : "border-amber-700/30 bg-amber-50 text-amber-900"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  loading
                    ? "bg-stone-400"
                    : payload?.connected && payload.data
                      ? "bg-emerald-600"
                      : "bg-amber-600"
                }`}
              />
              {loading
                ? "Fetching Endpoint..."
                : payload?.connected && payload.data
                  ? "Local Network Data Loaded"
                  : payload?.connected
                    ? "Connected (No Matching Row)"
                    : "Endpoint Ready (Local Network Offline)"}
            </span>
            <button
              type="button"
              onClick={handleRefresh}
              className="border border-[#24231f] px-4 py-2 text-[11px] uppercase tracking-[0.15em] transition-colors hover:bg-[#24231f] hover:text-[#f7f5f0]"
            >
              Refresh Fetch
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-6 border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-900">
            {error}
          </div>
        )}

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.25fr_0.9fr]">
          {/* Left: Endpoint Fetch Result / Garment Data */}
          <section className="border border-[#dedbd3] bg-white/70 p-6 md:p-8">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-stone-500">
              Fetched Endpoint Data
            </h2>

            {loading ? (
              <p className="mt-6 text-sm text-stone-600">
                Fetching <code className="font-mono">{apiPath}</code>...
              </p>
            ) : payload?.data ? (
              <div className="mt-6 space-y-6">
                <div className="flex flex-col gap-6 sm:flex-row">
                  {imageSrc ? (
                    <div className="aspect-[3/4] w-44 shrink-0 overflow-hidden bg-[#ebe9e3]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageSrc}
                        alt={styleLabel || `${cutno} ${idPrint ?? ""}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0 flex-1 space-y-2">
                    <h3 className="font-serif text-2xl">
                      {styleLabel || `Cut ${cutno}`}
                    </h3>
                    {colorLabel ? (
                      <p className="text-sm text-stone-600">
                        Color: <span className="text-[#24231f]">{colorLabel}</span>
                      </p>
                    ) : null}
                    {stockLabel ? (
                      <p className="text-sm text-stone-600">
                        Balance / Stock:{" "}
                        <span className="text-[#24231f]">{stockLabel}</span>
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="overflow-x-auto border-t border-[#dedbd3] pt-5">
                  <table className="w-full text-left text-xs">
                    <tbody className="divide-y divide-[#ebe9e3]">
                      {Object.entries(payload.data).map(([key, value]) => (
                        <tr key={key}>
                          <th className="py-2 pr-4 font-mono uppercase text-stone-500">
                            {key}
                          </th>
                          <td className="py-2 font-mono text-[#24231f]">
                            {value === null || value === undefined
                              ? "—"
                              : String(value)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {payload.items.length > 1 && (
                  <div className="border-t border-[#dedbd3] pt-5">
                    <p className="text-[11px] uppercase tracking-[0.15em] text-stone-500">
                      Related Items ({payload.items.length})
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {payload.items.map((item, idx) => {
                        const itemPrint = getStringField(item, [
                          "id_print",
                          "print_id",
                          "style",
                          "style_code",
                          "color",
                        ]);
                        const href = buildGarmentPath(cutno, itemPrint);
                        return (
                          <Link
                            key={`${itemPrint}-${idx}`}
                            href={href}
                            className="border border-[#dedbd3] px-3 py-1.5 font-mono text-xs transition-colors hover:border-[#24231f]"
                          >
                            {cutno}/{itemPrint || idx + 1}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                <p className="text-sm leading-6 text-stone-700">
                  {payload?.message ||
                    "Endpoint is active and ready. Data will load automatically once your machine is connected to the local network SQL Server."}
                </p>
                {payload?.detail ? (
                  <p className="border-l-2 border-amber-600/50 bg-amber-50/70 px-4 py-2.5 font-mono text-xs text-stone-600">
                    {payload.detail}
                  </p>
                ) : null}
                <div className="rounded bg-[#f2efe8] p-4 font-mono text-xs text-stone-700">
                  <pre className="overflow-x-auto">
                    {JSON.stringify(payload, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </section>

          {/* Right: Easy Link Reference & Quick Jump */}
          <aside className="space-y-6">
            <div className="border border-[#dedbd3] bg-white/70 p-6">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-stone-500">
                Easy Link Endpoints
              </h2>
              <p className="mt-2 text-xs leading-5 text-stone-600">
                Use these URLs to link from another app, QR code, or service.
                Adding <code className="font-mono">?format=json</code> or{" "}
                <code className="font-mono">Accept: application/json</code> to
                the page URL returns JSON directly.
              </p>

              <div className="mt-5 space-y-4 text-xs">
                {[
                  {
                    key: "page",
                    label: "Page URL",
                    value: `${origin}${pagePath}`,
                  },
                  {
                    key: "api",
                    label: "JSON API Endpoint",
                    value: `${origin}${apiPath}`,
                  },
                  {
                    key: "directJson",
                    label: "Direct Link (JSON)",
                    value: `${origin}${pagePath}?format=json`,
                  },
                  {
                    key: "cutnoApi",
                    label: "All Items by Cut No",
                    value: `${origin}${cutnoApiPath}`,
                  },
                ].map((entry) => (
                  <div
                    key={entry.key}
                    className="border border-[#dedbd3] bg-[#f7f5f0] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-[0.14em] text-stone-500">
                        {entry.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(entry.key, entry.value)}
                        className="text-[10px] uppercase tracking-[0.14em] underline underline-offset-4 hover:text-[#777b62]"
                      >
                        {copiedKey === entry.key ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p className="mt-1.5 break-all font-mono text-[11px] text-[#24231f]">
                      {entry.value}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleNavigate}
              className="border border-[#dedbd3] bg-white/70 p-6"
            >
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-stone-500">
                Open Another Cut No / Id Print
              </h2>
              <div className="mt-4 space-y-3">
                <div>
                  <label
                    htmlFor="cutnoInput"
                    className="block text-[10px] uppercase tracking-[0.14em] text-stone-600"
                  >
                    Cut No
                  </label>
                  <input
                    id="cutnoInput"
                    value={nextCutno}
                    onChange={(e) => setNextCutno(e.target.value)}
                    placeholder="103329"
                    required
                    className="mt-1 w-full border border-black/15 bg-transparent px-3 py-2 font-mono text-sm outline-none focus:border-[#24231f]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="idPrintInput"
                    className="block text-[10px] uppercase tracking-[0.14em] text-stone-600"
                  >
                    Id Print
                  </label>
                  <input
                    id="idPrintInput"
                    value={nextIdPrint}
                    onChange={(e) => setNextIdPrint(e.target.value)}
                    placeholder="05Z5"
                    className="mt-1 w-full border border-black/15 bg-transparent px-3 py-2 font-mono text-sm outline-none focus:border-[#24231f]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full bg-[#24231f] py-3 text-[11px] uppercase tracking-[0.16em] text-[#f7f5f0] transition-opacity hover:opacity-85"
                >
                  Open &amp; Fetch Endpoint
                </button>
              </div>
            </form>
          </aside>
        </div>
      </main>
    </div>
  );
}
