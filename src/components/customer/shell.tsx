"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChefHat, ShoppingCart, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { IdentityGate } from "./identity-gate";
import { useCustomer } from "./store";

export function CustomerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { cartCount, ready, identity } = useCustomer();
  return (
    <div className="ks-customer">
      <a href="#customer-main" className="ks-skip">
        Skip to content
      </a>
      <header className="ks-header">
        <div className="ks-header-inner">
          <Link href="/customer" className="ks-logo">
            <ChefHat size={26} strokeWidth={1.7} />
            <span>KitchenSync</span>
          </Link>
          <nav className="ks-main-nav" aria-label="Customer navigation">
            <Link
              href="/customer"
              aria-current={pathname === "/customer" ? "page" : undefined}
            >
              Home
            </Link>
            <Link
              href="/customer/restaurants"
              aria-current={
                pathname.startsWith("/customer/restaurants")
                  ? "page"
                  : undefined
              }
            >
              Restaurants
            </Link>
            <Link
              href="/customer/orders"
              aria-current={
                pathname.startsWith("/customer/orders") ? "page" : undefined
              }
            >
              Orders
            </Link>
          </nav>
          <div className="ks-header-actions">
            <Link
              href="/customer/cart"
              className="ks-header-icon"
              aria-label={`Cart, ${ready ? cartCount : 0} items`}
              aria-current={pathname === "/customer/cart" ? "page" : undefined}
            >
              <ShoppingCart size={22} />
              {ready && cartCount > 0 && (
                <span className="ks-cart-badge">{cartCount}</span>
              )}
            </Link>
            <div className="ks-profile-wrap">
              <Link
                href="/customer/account"
                className="ks-header-icon"
                aria-label={
                  identity?.mode === "email"
                    ? `Customer account: ${identity.email}`
                    : "Customer account or guest access"
                }
                aria-current={
                  pathname === "/customer/account" ? "page" : undefined
                }
              >
                <UserRound size={22} />
              </Link>
            </div>
          </div>
        </div>
      </header>
      <main id="customer-main" className="ks-main">
        {children}
      </main>
      <footer className="ks-footer">
        <span>KitchenSync · Good food, a little closer.</span>
        <span>Made for good food.</span>
      </footer>
      <IdentityGate />
    </div>
  );
}
