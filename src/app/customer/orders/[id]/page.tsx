import { OrderStatusView } from "@/components/customer/orders";

export default async function OrderStatusPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <OrderStatusView orderId={id} />;
}
