"use client";

import { QrCode, Utensils, ShoppingBag, ClipboardList } from "lucide-react";
import { useCustomer } from "./store-runtime";
import { MenuView } from "./menu";

export function CustomerHome() {
  const { table } = useCustomer();
  if (table) return <MenuView restaurantId={table.restaurantId} />;

  return (
    <div className="ks-page qr-welcome">
      <section className="qr-welcome-card">
        <span className="qr-welcome-icon">
          <QrCode size={42} aria-hidden="true" />
        </span>
        <span className="qr-welcome-kicker">YOUR TABLE, YOUR MENU</span>
        <h1>
          Your table.
          <br />
          <em>Your next favourite meal.</em>
        </h1>
        <p>
          Scan the QR code on your table to explore the menu, choose your food,
          and send your order to the kitchen.
        </p>
        <div className="qr-welcome-steps">
          <div>
            <Utensils size={22} aria-hidden="true" />
            <strong>1. Scan the code</strong>
            <span>Open your restaurant’s menu.</span>
          </div>
          <div>
            <ShoppingBag size={22} aria-hidden="true" />
            <strong>2. Choose your favourites</strong>
            <span>Add dishes to your cart.</span>
          </div>
          <div>
            <ClipboardList size={22} aria-hidden="true" />
            <strong>3. Place your order</strong>
            <span>Follow updates from the kitchen.</span>
          </div>
        </div>
        <small>Need the QR code? Ask a member of staff.</small>
      </section>
    </div>
  );
}
