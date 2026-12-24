import { connection } from "next/server";

export async function GET(request: Request) {
  await connection();

  const token = new URL(request.url).searchParams.get("token");
  if (!token) {
    return Response.json({ error: "Product image token is required." }, { status: 400 });
  }

  try {
    const response = await fetch(
      `http://127.0.0.1:8000/images/local/${encodeURIComponent(token)}`,
      { cache: "no-store" },
    );
    const headers = new Headers();
    for (const name of ["content-type", "content-length", "cache-control"]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }

    return new Response(await response.arrayBuffer(), {
      status: response.status,
      headers,
    });
  } catch (error) {
    console.error("Could not retrieve the product image from the Python backend.", error);
    return Response.json(
      { error: "Python image service is unavailable. Check that the backend is running." },
      { status: 502 },
    );
  }
}
