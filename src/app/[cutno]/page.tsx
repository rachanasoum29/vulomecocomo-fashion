import { Suspense } from "react";
import { GarmentEndpointClient } from "@/components/GarmentEndpointClient";

async function CutnoParamsLoader({
  params,
}: {
  params: Promise<{ cutno: string }>;
}) {
  const { cutno } = await params;
  return <GarmentEndpointClient cutno={decodeURIComponent(cutno)} />;
}

export default function GarmentCutnoPage(props: PageProps<"/[cutno]">) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f7f5f0] p-10 text-sm text-stone-600">
          Loading cut number endpoint...
        </div>
      }
    >
      <CutnoParamsLoader params={props.params} />
    </Suspense>
  );
}
