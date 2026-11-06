"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardList,
  Coffee,
  House,
  ShoppingCart,
  Store,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { IdentityGate } from "./identity-gate";
import { useCustomer, tableHref } from "./store-runtime";

export function CustomerShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { cartCount, ready, identity, error, table, tableCode, tableError } =
    useCustomer();
  return (
    <div className="ks-customer">
      <a href="#customer-main" className="ks-customer-skip">
        Skip to content
      </a>
      <header className="ks-customer-header">
        <div className="ks-header-inner">
          <Link href="/customer" className="ks-logo">
            <span className="ks-logo-mark">
              <Coffee size={24} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="ks-logo-wordmark">
              KitchenSync<span className="ks-logo-period">.</span>
              <small>GOOD FOOD, A LITTLE CLOSER</small>
            </span>
          </Link>
          <nav className="ks-main-nav" aria-label="Customer navigation">
            <Link
              href="/customer"
              aria-current={pathname === "/customer" ? "page" : undefined}
            >
              <House size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>Home</span>
            </Link>
            <Link
              href="/customer/restaurants"
              aria-current={
                pathname.startsWith("/customer/restaurants")
                  ? "page"
                  : undefined
              }
            >
              <Store size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>Restaurants</span>
            </Link>
            <Link
              href="/customer/orders"
              aria-current={
                pathname.startsWith("/customer/orders") ? "page" : undefined
              }
            >
              <ClipboardList size={17} strokeWidth={1.9} aria-hidden="true" />
              <span>Orders</span>
            </Link>
          </nav>
          <div className="ks-customer-header-actions">
            <Link
              href={tableHref("/customer/cart", tableCode)}
              className="ks-header-icon ks-header-cart"
              aria-label={`Cart, ${ready ? cartCount : 0} items`}
              aria-current={pathname === "/customer/cart" ? "page" : undefined}
            >
              <ShoppingCart size={20} strokeWidth={1.9} aria-hidden="true" />
              <span className="ks-action-label">Cart</span>
              {ready && cartCount > 0 && (
                <span className="ks-cart-badge">{cartCount}</span>
              )}
            </Link>
            <div className="ks-profile-wrap">
              <Link
                href="/customer/account"
                className="ks-header-icon ks-header-account"
                aria-label={
                  identity?.mode === "email"
                    ? `Customer account: ${identity.email}`
                    : "Customer account or guest access"
                }
                aria-current={
                  pathname === "/customer/account" ? "page" : undefined
                }
              >
                <UserRound size={20} strokeWidth={1.9} aria-hidden="true" />
                <span className="ks-action-label">Account</span>
              </Link>
            </div>
          </div>
        </div>
      </header>
      <main id="customer-main" className="ks-main">
        {error && (
          <p className="ks-error" role="alert">
            {error}
          </p>
        )}
        {tableError ? (
          <p className="ks-error" role="alert">
            {tableError}
          </p>
        ) : tableCode && !table ? (
          <p className="ks-loading" role="status">
            Loading your table…
          </p>
        ) : (
          children
        )}
      </main>
      <footer className="ks-customer-footer">
        <span>KitchenSync · Good food, a little closer.</span>
        <span>Made for good food.</span>
      </footer>
      {!tableCode && <IdentityGate />}
    </div>
  );
}
