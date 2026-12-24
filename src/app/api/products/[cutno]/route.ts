import type { NextRequest } from "next/server";
import {
  createOptionsResponse,
  proxyGarmentEndpoint,
} from "@/lib/garment-endpoint";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/products/[cutno]">,
) {
  const { cutno } = await ctx.params;
  return proxyGarmentEndpoint(cutno);
}

export async function OPTIONS() {
  return createOptionsResponse();
}
