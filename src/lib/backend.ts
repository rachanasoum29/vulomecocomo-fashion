const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";

/**
 * Resolve the Python backend URL from environment variables, falling back to
 * localhost in local development.
 */
export function getBackendUrl(path: string): string {
  const raw = (process.env.BACKEND_API_URL || process.env.PYTHON_API_URL || "").trim();
  if (!raw && process.env.VERCEL) {
    throw new Error("BACKEND_API_URL is not configured in Vercel environment variables.");
  }
  const base = (raw || DEFAULT_BACKEND_URL).replace(/\/+$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}
