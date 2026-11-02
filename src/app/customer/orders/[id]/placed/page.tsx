import { OrderPlacedView } from "@/components/customer/orders";

export default async function OrderPlacedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderPlacedView orderId={id} />;
}
