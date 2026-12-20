"use client";

import { useEffect, useState } from "react";
import { LoadingIndicator } from "@/components/loading-indicator";
import PurchaseRecommendations from "@/components/purchase-recommendations";
import { api } from "@/lib/backend/client";
import type { Workspace } from "@/lib/backend/types";

export default function InventoryPurchasePage() {
  const [data, setData] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void api<Workspace>("workspace").then(
      (result) => {
        if (active) setData(result);
      },
      (reason: Error) => {
        if (active) setError(reason.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  if (error) return <p role="alert">Could not load inventory. {error}</p>;
  if (!data) return <LoadingIndicator />;
  return (
    <section className="inventory-panel">
      <PurchaseRecommendations data={data} ingredients={data.ingredients} />
    </section>
  );
}
