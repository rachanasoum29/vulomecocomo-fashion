export async function fetchWf10Data(): Promise<unknown[]> {
  const response = await fetch("/api/wf10", { cache: "no-store" });
  const json: { data?: unknown[]; error?: string } = await response.json();
  if (!response.ok) throw new Error(json.error ?? `Request failed with status ${response.status}.`);
  return json.data ?? [];
}
