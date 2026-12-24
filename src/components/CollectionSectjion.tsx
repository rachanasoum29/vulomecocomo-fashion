"use client";

import { useEffect, useState } from "react";
import {
  fetchProducts,
  type Product,
  type ProductFilters,
} from "@/lib/products";

export function CollectionSection({
  initialFilters = {},
}: {
  initialFilters?: ProductFilters;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetchProducts(initialFilters)
      .then((items) => {
        if (active) setProducts(items);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to fetch product data from SQL Server.",
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    initialFilters.division,
    initialFilters.category,
    initialFilters.price,
    initialFilters.fabric,
    initialFilters.print,
    initialFilters.stock,
    initialFilters.q,
  ]);

  if (loading) return <p>Loading collection...</p>;

  if (error) {
    return (
      <div>
        <p>Products could not be loaded from the database.</p>
        <p>{error}</p>
      </div>
    );
  }

  if (products.length === 0) {
    return <p>No garments match the selected filters.</p>;
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
      {products.map((item) => (
        <article key={item.style_code}>
          {item.image_url && <img src={item.image_url} alt={item.name} />}
          <h3>{item.name}</h3>
          <p>{item.style_code}</p>
          {typeof item.price === "number" && <p>${item.price.toFixed(2)}</p>}
        </article>
      ))}
    </div>
  );
}
