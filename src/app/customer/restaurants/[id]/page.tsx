import { MenuView } from "@/components/customer/menu";

export default async function RestaurantMenuPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <MenuView restaurantId={id} />;
}
