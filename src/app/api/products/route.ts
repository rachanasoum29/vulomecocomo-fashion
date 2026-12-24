import { NextRequest, NextResponse } from "next/server";

const PYTHON_API_URL = process.env.PYTHON_API_URL || "http://127.0.0.1:5000";

export async function GET(req: NextRequest) {
  const qs = req.nextUrl.searchParams.toString();
  const target = `${PYTHON_API_URL}/api/products${qs ? `?${qs}` : ""}`;

  try {
    const res = await fetch(target, { cache: "no-store" });
    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch (err) {
    const detail =
      err instanceof Error ? err.message : "Failed to reach Python API";
    return NextResponse.json(
      {
        error: "Unable to fetch product data from SQL Server.",
        detail,
      },
      { status: 502 },
    );
  }
}
