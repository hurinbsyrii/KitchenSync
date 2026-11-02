import { OrderConfirmedView } from "@/components/customer/orders";

export default async function OrderConfirmedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderConfirmedView orderId={id} />;
}
