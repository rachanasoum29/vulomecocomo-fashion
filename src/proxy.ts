import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;

  if (
    pathname === "/" ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/images/") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  const accept = request.headers.get("accept") || "";
  const wantsJson =
    searchParams.get("format") === "json" ||
    (accept.includes("application/json") && !accept.includes("text/html"));

  if (!wantsJson) {
    return NextResponse.next();
  }

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 1 || segments.length === 2) {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = `/api/products/${segments.map(encodeURIComponent).join("/")}`;
    return NextResponse.rewrite(rewriteUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|images|.*\\..*).*)"],
};
