import { Suspense } from "react";
import { GarmentEndpointClient } from "@/components/GarmentEndpointClient";

async function GarmentParamsLoader({
  params,
}: {
  params: Promise<{ cutno: string; id_print: string }>;
}) {
  const { cutno, id_print } = await params;
  return (
    <GarmentEndpointClient
      cutno={decodeURIComponent(cutno)}
      idPrint={decodeURIComponent(id_print)}
    />
  );
}

export default function GarmentCutnoPrintPage(
  props: PageProps<"/[cutno]/[id_print]">,
) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#f7f5f0] p-10 text-sm text-stone-600">
          Loading garment endpoint...
        </div>
      }
    >
      <GarmentParamsLoader params={props.params} />
    </Suspense>
  );
}
