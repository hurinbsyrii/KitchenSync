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
        <span className="qr-welcome-kicker">WELCOME TO KITCHENSYNC</span>
        <h1>
          Your table.
          <br />
          <em>Your next favourite meal.</em>
        </h1>
        <p>
          Scan the QR code on your table with your phone’s camera to open this
          restaurant’s menu and start your order.
        </p>
        <div className="qr-welcome-steps">
          <div>
            <Utensils size={22} aria-hidden="true" />
            <strong>1. Scan & explore</strong>
            <span>See the menu for your restaurant.</span>
          </div>
          <div>
            <ShoppingBag size={22} aria-hidden="true" />
            <strong>2. Choose your dishes</strong>
            <span>Add your favourites to your cart.</span>
          </div>
          <div>
            <ClipboardList size={22} aria-hidden="true" />
            <strong>3. Confirm your order</strong>
            <span>Send it to the kitchen and follow its status.</span>
          </div>
        </div>
        <small>Can’t find the QR code? Ask a member of staff for help.</small>
      </section>
    </div>
  );
}
