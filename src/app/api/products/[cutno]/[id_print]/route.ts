import type { NextRequest } from "next/server";
import {
  createOptionsResponse,
  proxyGarmentEndpoint,
} from "@/lib/garment-endpoint";

export async function GET(
  _req: NextRequest,
  ctx: RouteContext<"/api/products/[cutno]/[id_print]">,
) {
  const { cutno, id_print } = await ctx.params;
  return proxyGarmentEndpoint(cutno, id_print);
}

export async function OPTIONS() {
  return createOptionsResponse();
}
