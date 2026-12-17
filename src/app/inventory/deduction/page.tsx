import { redirect } from "next/navigation";

export default function AutomaticIngredientsDeductionRoute() {
  redirect("/inventory?view=usage#kitchen-usage");
}
