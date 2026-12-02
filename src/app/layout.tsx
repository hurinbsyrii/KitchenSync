import type { Metadata } from "next";
import type { ReactNode } from "react";
import { brandFontVariable } from "@/components/brand-logo";
import StockReminderWidget from "@/components/stock-reminder";
import "./globals.css";

export const metadata: Metadata = {
  title: "KitchenSync | A little more in sync",
  description:
    "A fresh start for your food business. Bring your kitchen, orders, and inventory together with KitchenSync.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={brandFontVariable}>
      {/* Browser extensions can add attributes such as cz-shortcut-listen before hydration. */}
      <body suppressHydrationWarning>
        {children}
        <StockReminderWidget />
      </body>
    </html>
  );
}
