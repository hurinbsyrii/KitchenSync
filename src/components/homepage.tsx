"use client";

import Image from "next/image";
import Link from "next/link";
import BrandLogo, { brandFontVariable } from "@/components/brand-logo";
import RollingLabel from "@/components/rolling-label";
import { DM_Sans, Jost } from "next/font/google";
import SignInDialog from "@/components/sign-in-dialog";
import "@/app/homepage.css";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Asterisk,
  ChevronDown,
  CircleCheck,
  Coffee,
  Leaf,
  PackageCheck,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Store,
  Wheat,
} from "lucide-react";

// The "about" section uses DM Sans, to match its reference design.
const aboutFont = DM_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  display: "swap",
  variable: "--font-about",
});

// The features section uses Jost, a geometric face like its reference.
const colsFont = Jost({
  subsets: ["latin"],
  weight: ["300", "400"],
  display: "swap",
  variable: "--font-cols",
});

type PreviewTab = "orders" | "stock" | "expiry";

const features = [
  {
    label: "Order Flow",
    image: "/images/features/order-flow.webp",
    description:
      "Orders move from counter to kitchen while customers stay in the loop.",
  },
  {
    label: "Receipts & Stock",
    image: "/images/features/receipts-stock.webp",
    description: "Scan a purchase receipt, check the details, and add stock.",
  },
  {
    label: "Stock Planning",
    image: "/images/features/stock-planning.webp",
    description:
      "A daily-average estimate from accepted orders helps plan ingredients.",
  },
  {
    label: "Expiry & Waste",
    image: "/images/features/expiry-waste.webp",
    description:
      "Track expiry dates, use what’s first, and see where food is wasted.",
  },
];

const faqs = [
  {
    question: "Who is KitchenSync made for?",
    answer:
      "KitchenSync is designed for small and medium food and beverage businesses, including cafés, restaurants, bakeries, food stalls, and catering teams. The goal is to connect ordering and ingredient management in one place.",
  },
  {
    question: "Will my business have its own workspace?",
    answer:
      "Each company has its own workspace, staff access, menu, recipes, and stock records.",
  },
  {
    question: "How does receipt scanning update my stock?",
    answer:
      "Receipt scanning extracts purchase details on your device. A staff member reviews and corrects the results before confirming the receipt and adding stock.",
  },
  {
    question: "Does KitchenSync make purchasing decisions for me?",
    answer:
      "No. The demand estimate is based on a daily average of accepted orders. Your team decides what to purchase.",
  },
  {
    question: "Can I use the full system today?",
    answer:
      "You can register a business, manage inventory and menus, and accept dine-in orders through table QR codes. Online payments and trained forecasting are not yet connected.",
  },
];

const aboutSlides = [
  {
    tag: "Counter",
    image: "/images/about/counter.webp",
    title: "Orders In One Flow",
    text: "Table QR and counter orders land in one shared queue.",
    caption: "Every order, from table to pass, in one place.",
  },
  {
    tag: "Kitchen",
    image: "/images/about/kitchen.webp",
    title: "Prepare Together",
    text: "See what to cook next and keep customers updated.",
    caption: "A shared view of what’s cooking next.",
  },
  {
    tag: "Stockroom",
    image: "/images/about/stockroom.webp",
    title: "Stock That Keeps Up",
    text: "Scan receipts and let recipes track ingredient use.",
    caption: "Ingredients that keep up with what you serve.",
  },
  {
    tag: "Expiry",
    image: "/images/about/expiry.webp",
    title: "Waste Less Food",
    text: "Spot what expires first and see where food goes to waste.",
    caption: "Less waste, and more good food served.",
  },
];

export default function Homepage() {
  const [signInOpen, setSignInOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("orders");
  const [orderStage, setOrderStage] = useState(0);
  const stages = ["Confirmed", "Preparing", "Ready"];
  const [headerHidden, setHeaderHidden] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const lastScrollY = useRef(0);
  const afterHeroRef = useRef<HTMLDivElement>(null);
  const [aboutIndex, setAboutIndex] = useState(0);
  const [activeFeature, setActiveFeature] = useState(0);
  const [leavingFeature, setLeavingFeature] = useState<number | null>(null);
  const showFeature = (index: number) => {
    if (index === activeFeature) return;
    setLeavingFeature(activeFeature);
    setActiveFeature(index);
  };

  const aboutTouchX = useRef<number | null>(null);

  const goToAbout = (index: number) =>
    setAboutIndex(Math.max(0, Math.min(aboutSlides.length - 1, index)));

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      const content = afterHeroRef.current;
      setPastHero(
        content ? content.getBoundingClientRect().top <= 80 : y > 400,
      );
      if (y < 140) setHeaderHidden(false);
      else if (delta > 6) setHeaderHidden(true);
      else if (delta < -6) setHeaderHidden(false);
      if (Math.abs(delta) > 6 || y < 140) lastScrollY.current = y;
    };
    lastScrollY.current = window.scrollY;
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className={`ks-home ${brandFontVariable}`} id="top">
      <a className="ks-skip" href="#main-content">
        Skip to content
      </a>
      <div
        className={`ks-header-bar ${
          headerHidden ? "ks-header-bar-hidden" : ""
        } ${pastHero ? "ks-header-bar-solid" : ""}`}
      >
        <header className="ks-header">
          <Link className="brand" href="/" aria-label="KitchenSync home">
            <BrandLogo />
          </Link>
          <div className="ks-header-actions">
            <button
              className="ks-signin-button"
              type="button"
              aria-haspopup="dialog"
              onClick={() => setSignInOpen(true)}
            >
              Sign in
            </button>
            <Link
              href="/register"
              className="ks-button ks-header-cta ks-roll-trigger"
            >
              <RollingLabel text="Get started" />
            </Link>
          </div>
        </header>
      </div>

      <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />

      <main id="main-content">
        <section className="ks-hero" aria-labelledby="hero-title">
          <Image
            src="/images/cafe-storefront.jpg"
            alt=""
            fill
            preload
            sizes="100vw"
            className="ks-hero-photo"
          />
          <div className="ks-container">
            <div className="ks-hero-copy">
              <h1 id="hero-title">
                Your passion. Your kitchen.
                <br />
                <em>A little more in sync.</em>
              </h1>
              <p>
                Bring your orders, ingredient stock, and team together, so you
                can focus on what you love to serve.
              </p>
              <div className="ks-hero-actions">
                <Link className="ks-button ks-roll-trigger" href="/register">
                  <RollingLabel text="Register your business" />
                  <ArrowUpRight size={16} />
                </Link>
              </div>
            </div>
          </div>
        </section>
        <div className="ks-after-hero" ref={afterHeroRef}>
          <section
            className={`ks-about ${aboutFont.variable}`}
            id="about"
            aria-labelledby="about-title"
          >
            <div className="ks-about-card">
              <div className="ks-about-head">
                <div>
                  <span className="ks-about-tag">How It Fits Together</span>
                  <h2 id="about-title">
                    Behind Every
                    <br />
                    <em>Great Meal.</em>
                  </h2>
                </div>
                <p>
                  Orders, stock, and your team, connected in one place, from the
                  front counter to the stockroom.
                </p>
              </div>
              <div className="ks-about-body">
                <div className="ks-about-step">
                  <p className="ks-about-count" aria-live="polite">
                    {aboutIndex + 1}
                    <span>/{aboutSlides.length}</span>
                  </p>
                  <p className="ks-about-caption">
                    {aboutSlides[aboutIndex].caption}
                  </p>
                  <div className="ks-about-controls">
                    <button
                      type="button"
                      aria-label="Previous"
                      onClick={() => goToAbout(aboutIndex - 1)}
                      disabled={aboutIndex === 0}
                    >
                      <ArrowLeft size={17} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next"
                      onClick={() => goToAbout(aboutIndex + 1)}
                      disabled={aboutIndex === aboutSlides.length - 1}
                    >
                      <ArrowRight size={17} />
                    </button>
                  </div>
                </div>
                <div
                  className="ks-about-viewport"
                  onTouchStart={(e) => {
                    aboutTouchX.current = e.touches[0].clientX;
                  }}
                  onTouchEnd={(e) => {
                    const start = aboutTouchX.current;
                    aboutTouchX.current = null;
                    if (start === null) return;
                    const dx = e.changedTouches[0].clientX - start;
                    if (Math.abs(dx) > 40) {
                      goToAbout(aboutIndex + (dx < 0 ? 1 : -1));
                    }
                  }}
                >
                  <ul
                    className="ks-about-track"
                    style={{ "--about-index": aboutIndex } as CSSProperties}
                  >
                    {aboutSlides.map((slide, i) => (
                      <li
                        key={slide.tag}
                        className={`ks-about-slide ${
                          i === aboutIndex ? "ks-about-slide-active" : ""
                        }`}
                      >
                        <Image
                          src={slide.image}
                          alt=""
                          fill
                          sizes="(max-width: 760px) 85vw, 380px"
                        />
                        <span className="ks-about-slide-tag">{slide.tag}</span>
                        <div className="ks-about-slide-copy">
                          <h3>{slide.title}</h3>
                          <p>{slide.text}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </section>

          <section
            className={`ks-features-section ${colsFont.variable}`}
            id="features"
            aria-labelledby="features-title"
          >
            <div className="ks-container">
              <div className="ks-cols">
                <div className="ks-cols-layer">
                  <p className="ks-cols-tagline">
                    Four connected ways
                    <br />
                    to care for your kitchen
                  </p>
                  <Asterisk
                    className="ks-cols-mark"
                    size={34}
                    strokeWidth={2.4}
                    aria-hidden="true"
                  />
                  <div className="ks-cols-headline">
                    <h2 className="ks-cols-title" id="features-title">
                      A Smoother Day,
                      <br />
                      From Start To Finish
                    </h2>
                    <Link href="/register" className="ks-cols-pill">
                      Explore KitchenSync
                    </Link>
                  </div>
                </div>
                {/* White copies of the text above, one per column, each
                    clipped to its column and wiped in with its photo. */}
                {features.map((feature, i) => (
                  <div
                    key={feature.label}
                    className={`ks-cols-layer ks-cols-layer-light ${
                      i === activeFeature
                        ? "ks-cols-layer-active"
                        : i === leavingFeature
                          ? "ks-cols-layer-leaving"
                          : ""
                    }`}
                    style={{ "--col": i } as CSSProperties}
                    aria-hidden="true"
                  >
                    <p className="ks-cols-tagline">
                      Four connected ways
                      <br />
                      to care for your kitchen
                    </p>
                    <Asterisk
                      className="ks-cols-mark"
                      size={34}
                      strokeWidth={2.4}
                    />
                    <div className="ks-cols-headline">
                      <p className="ks-cols-title">
                        A Smoother Day,
                        <br />
                        From Start To Finish
                      </p>
                      <span className="ks-cols-pill">Explore KitchenSync</span>
                    </div>
                  </div>
                ))}
                {features.map((feature, i) => (
                  <article
                    key={feature.label}
                    className={`ks-col ${
                      i === activeFeature
                        ? "ks-col-active"
                        : i === leavingFeature
                          ? "ks-col-leaving"
                          : ""
                    }`}
                    style={{ gridColumn: i + 1 }}
                    tabIndex={0}
                    onMouseEnter={() => showFeature(i)}
                    onFocus={() => showFeature(i)}
                    onClick={() => showFeature(i)}
                  >
                    <div className="ks-col-media">
                      <Image
                        src={feature.image}
                        alt=""
                        fill
                        sizes="(max-width: 560px) 100vw, (max-width: 900px) 50vw, 25vw"
                      />
                    </div>
                    <div className="ks-col-copy">
                      <p>{feature.description}</p>
                      <h3>{feature.label}</h3>
                    </div>
                  </article>
                ))}
              </div>
              <div className="ks-workspace-line">
                <ShieldCheck size={20} strokeWidth={1.4} />
                <p>
                  <strong>One home for your business.</strong> Company profiles
                  and role-based staff access are designed to keep every team’s
                  work in its own space.
                </p>
                <Link href="/register">
                  Make it yours <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </section>

          <section className="ks-workflow ks-container" id="workflow">
            <div className="ks-section-heading">
              <div>
                <h2>
                  Everything has
                  <br />
                  <em>its place.</em>
                </h2>
              </div>
              <p>
                Explore a small illustration of how a connected
                <br className="ks-desktop-break" /> KitchenSync day could feel.
              </p>
            </div>
            <div className="ks-workflow-layout">
              <div
                className="ks-workflow-options"
                role="tablist"
                aria-label="Explore the KitchenSync workflow"
                aria-orientation="vertical"
              >
                {(
                  [
                    {
                      id: "orders",
                      icon: ShoppingBag,
                      title: "Keep the orders flowing.",
                      text: "A clear path from confirmed order to a meal ready to serve.",
                    },
                    {
                      id: "stock",
                      icon: PackageCheck,
                      title: "Know what’s in the kitchen.",
                      text: "See ingredient levels and spot what needs restocking.",
                    },
                    {
                      id: "expiry",
                      icon: Leaf,
                      title: "Make the most of every ingredient.",
                      text: "Use what expires first and plan around the food you have.",
                    },
                  ] as const
                ).map((item, index) => (
                  <button
                    type="button"
                    role="tab"
                    id={`tab-${item.id}`}
                    aria-selected={previewTab === item.id}
                    aria-controls={`panel-${item.id}`}
                    tabIndex={previewTab === item.id ? 0 : -1}
                    key={item.id}
                    className={`ks-workflow-option ${previewTab === item.id ? "is-active" : ""}`}
                    onClick={() => setPreviewTab(item.id)}
                    onKeyDown={(event) => {
                      if (
                        ["ArrowDown", "ArrowUp", "Home", "End"].includes(
                          event.key,
                        )
                      ) {
                        event.preventDefault();
                        const ids: PreviewTab[] = ["orders", "stock", "expiry"];
                        const next =
                          event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? 2
                              : (index +
                                  (event.key === "ArrowDown" ? 1 : -1) +
                                  3) %
                                3;
                        setPreviewTab(ids[next]);
                        document.getElementById(`tab-${ids[next]}`)?.focus();
                      }
                    }}
                  >
                    <item.icon size={22} strokeWidth={1.4} />
                    <span>
                      <strong>{item.title}</strong>
                      <span>{item.text}</span>
                    </span>
                    <ArrowUpRight size={17} />
                  </button>
                ))}
              </div>
              <div
                className="ks-demo-panel"
                role="tabpanel"
                id={`panel-${previewTab}`}
                aria-labelledby={`tab-${previewTab}`}
                tabIndex={0}
              >
                <div className="ks-demo-header">
                  <span>
                    <Coffee size={17} strokeWidth={1.5} /> The Daily Grind
                  </span>
                  <span className="ks-demo-badge">ILLUSTRATIVE PREVIEW</span>
                </div>
                <div className="ks-demo-body" aria-live="polite">
                  {previewTab === "orders" ? (
                    <>
                      <div className="ks-demo-title">
                        <div>
                          <span>YOUR KITCHEN BOARD</span>
                          <h3>A fresh order is in.</h3>
                        </div>
                        <span className={`ks-status ks-stage-${orderStage}`}>
                          <i /> {stages[orderStage]}
                        </span>
                      </div>
                      <div className="ks-ticket">
                        <div>
                          <strong>Order #KS1042</strong>
                          <span>Dine-in · Table 04</span>
                        </div>
                        <div className="ks-ticket-item">
                          <span>
                            <b>2×</b> Nasi Ayam
                          </span>
                          <span>RM16.00</span>
                        </div>
                        <div className="ks-ticket-item">
                          <span>
                            <b>1×</b> Iced Latte
                          </span>
                          <span>RM8.00</span>
                        </div>
                        <div className="ks-ticket-total">
                          <span>Order total</span>
                          <strong>RM24.00</strong>
                        </div>
                      </div>
                      <div className="ks-demo-bottom">
                        <span>
                          <CircleCheck size={15} /> Recipe-based stock deduction
                        </span>
                        <button
                          onClick={() => setOrderStage((orderStage + 1) % 3)}
                        >
                          {
                            [
                              "Start preparing",
                              "Mark as ready",
                              "Replay example",
                            ][orderStage]
                          }{" "}
                          <ArrowRight size={14} />
                        </button>
                      </div>
                    </>
                  ) : previewTab === "stock" ? (
                    <>
                      <div className="ks-demo-title">
                        <div>
                          <span>YOUR INGREDIENT SHELF</span>
                          <h3>A little clarity in stock.</h3>
                        </div>
                        <PackageCheck size={26} strokeWidth={1.3} />
                      </div>
                      <div className="ks-stock-table">
                        <div className="ks-stock-table-head">
                          <span>Ingredient</span>
                          <span>Available</span>
                          <span>Status</span>
                        </div>
                        {[
                          {
                            name: "Rice",
                            qty: "8.0 kg",
                            label: "Well stocked",
                            type: "good",
                          },
                          {
                            name: "Chicken",
                            qty: "1.2 kg",
                            label: "Restock soon",
                            type: "low",
                          },
                          {
                            name: "Fresh milk",
                            qty: "4.0 L",
                            label: "Use first",
                            type: "soon",
                          },
                        ].map((item) => (
                          <div key={item.name}>
                            <strong>{item.name}</strong>
                            <span>{item.qty}</span>
                            <span className={`ks-stock-tag ${item.type}`}>
                              {item.label}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="ks-demo-message">
                        <ReceiptText size={18} />
                        <span>
                          Receipt → staff verification → inventory update.
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="ks-demo-title">
                        <div>
                          <span>SMALL ACTIONS, LESS WASTE</span>
                          <h3>Good ingredients. Right on time.</h3>
                        </div>
                        <Sprout size={26} strokeWidth={1.3} />
                      </div>
                      <div className="ks-expiry-item">
                        <div className="ks-expiry-icon">
                          <Coffee size={24} strokeWidth={1.3} />
                        </div>
                        <div>
                          <strong>Fresh milk</strong>
                          <span>4.0 L available · Use within 2 days</span>
                        </div>
                        <span className="ks-stock-tag soon">Use first</span>
                      </div>
                      <div className="ks-expiry-item">
                        <div className="ks-expiry-icon">
                          <Wheat size={24} strokeWidth={1.3} />
                        </div>
                        <div>
                          <strong>Bread</strong>
                          <span>12 pieces available · Use today</span>
                        </div>
                        <span className="ks-stock-tag low">Prioritise</span>
                      </div>
                      <div className="ks-demo-message">
                        <Leaf size={18} />
                        <span>
                          Plan today’s menu around the ingredients that need a
                          little attention.
                        </span>
                      </div>
                    </>
                  )}
                </div>
                <div className="ks-demo-footer">
                  <span>
                    <span /> ONE CONNECTED WORKSPACE
                  </span>
                  <span>Sample data · interactive concept</span>
                </div>
              </div>
            </div>
          </section>

          <section className="ks-steps-section" id="how-it-works">
            <div className="ks-container">
              <div className="ks-centered-heading">
                <h2>
                  A simpler rhythm,
                  <br />
                  <em>in three little steps.</em>
                </h2>
              </div>
              <div className="ks-steps">
                {[
                  {
                    n: "01",
                    icon: Store,
                    title: "Make it your own.",
                    text: "Register your business, invite your team, and set up your menus and ingredient recipes.",
                  },
                  {
                    n: "02",
                    icon: ReceiptText,
                    title: "Connect your daily flow.",
                    text: "Review purchase receipts, receive orders, and keep ingredient usage tied to what you serve.",
                  },
                  {
                    n: "03",
                    icon: Sprout,
                    title: "Plan a little better.",
                    text: "Review restock suggestions, watch expiry dates, and learn from your sales and waste records.",
                  },
                ].map((step) => (
                  <article key={step.n}>
                    <span className="ks-step-number">{step.n}</span>
                    <step.icon size={28} strokeWidth={1.25} />
                    <h3>{step.title}</h3>
                    <p>{step.text}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          <section className="ks-faq ks-container" id="faq">
            <div>
              <h2>
                Good questions.
                <br />
                <em>Clear answers.</em>
              </h2>
              <p>
                A little more about the idea
                <br />
                behind KitchenSync.
              </p>
            </div>
            <div className="ks-faq-list">
              {faqs.map((faq) => (
                <details key={faq.question}>
                  <summary>
                    {faq.question}
                    <ChevronDown size={18} />
                  </summary>
                  <p>{faq.answer}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="ks-final-cta ks-container">
            <div className="ks-cta-leaf">
              <Sprout size={40} strokeWidth={1} />
            </div>
            <h2>
              Your next chapter,
              <br />
              <em>a little more in sync.</em>
            </h2>
            <p>
              For the business you’re growing and the food you love to make.
            </p>
            <Link className="ks-button" href="/register">
              Register your business <ArrowUpRight size={17} />
            </Link>
            <span>Set up your restaurant workspace.</span>
          </section>
        </div>
      </main>

      <footer className="ks-footer ks-container">
        <div>
          <Link className="brand" href="/" aria-label="KitchenSync home">
            <BrandLogo />
          </Link>
          <p>Thoughtfully connected. Simply managed.</p>
        </div>
        <nav aria-label="Footer navigation">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="#faq">FAQs</a>
          <Link href="/register">
            Company registration <ArrowUpRight size={12} />
          </Link>
        </nav>
        <div className="ks-footer-bottom">
          <span>© 2026 KitchenSync. Made for your everyday.</span>
          <span>Workshop II · Product concept</span>
          <a href="#top">
            Back to top <ArrowDown size={12} />
          </a>
        </div>
      </footer>
    </div>
  );
}
