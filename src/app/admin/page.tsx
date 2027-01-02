import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import AdminClient from "./admin-client";

export const metadata: Metadata = {
  title: "Admin Dashboard · Vulomecocomo Fashion",
  description: "Manage products, payment QR codes, hero images, discounts, best sellers, and visibility.",
};

async function AdminGate() {
  await connection();
  const initialAuthenticated = await isAdminAuthenticated();
  return <AdminClient initialAuthenticated={initialAuthenticated} />;
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f7f5f0] text-xs uppercase tracking-[0.18em] text-[#77766f]">
          Loading admin studio...
        </main>
      }
    >
      <AdminGate />
    </Suspense>
  );
}
