import { Inter } from "next/font/google";
import "./brand-logo.css";

const brandFont = Inter({
  subsets: ["latin"],
  weight: ["500", "600"],
  display: "swap",
  variable: "--font-brand",
});

/** Class that defines `--font-brand` (Inter) for a subtree. */
export const brandFontVariable = brandFont.variable;

type BrandMarkProps = {
  size?: number;
  className?: string;
};

/** The S-in-a-bowl mark with a leaf. Draws in `currentColor`. */
export function BrandMark({ size = 40, className }: BrandMarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={(size * 58) / 64}
      viewBox="0 0 64 58"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M5 29H59A27 27 0 0 1 5 29Z"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path
        d="M39.5 9.5C36.5 3.5 24 3.8 24 11.5C24 19.5 40 19.5 40 30.5C40 41 28.5 43.5 23 37.5"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      <path
        className="ks-brand-leaf"
        d="M44 22C43 11.5 50 3.5 61 2.5C61 13.5 54.5 21.5 44 22Z"
        fill="currentColor"
      />
    </svg>
  );
}

type BrandLogoProps = {
  /** Line under the name; pass `false` to hide it. */
  tagline?: string | false;
  className?: string;
};

/** Full logo: mark, "KitchenSync" wordmark and optional tagline. */
export default function BrandLogo({
  tagline = "A little more in sync.",
  className,
}: BrandLogoProps) {
  return (
    <span
      className={`ks-brand ${brandFont.variable}${className ? ` ${className}` : ""}`}
    >
      <BrandMark className="ks-brand-mark" />
      <span className="ks-brand-text">
        <span className="ks-brand-name">KitchenSync</span>
        {tagline ? <span className="ks-brand-tagline">{tagline}</span> : null}
      </span>
    </span>
  );
}
