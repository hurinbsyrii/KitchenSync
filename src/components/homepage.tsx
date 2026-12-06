"use client";

import Image from "next/image";
import Link from "next/link";
import BrandLogo, { brandFontVariable } from "@/components/brand-logo";
import RollingLabel from "@/components/rolling-label";
import SignInDialog from "@/components/sign-in-dialog";
import "@/app/homepage.css";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  CircleCheck,
  Coffee,
  CookingPot,
  Leaf,
  PackageCheck,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Store,
  Wheat,
} from "lucide-react";

type PreviewTab = "orders" | "stock" | "expiry";

const features = [
  {
    icon: CookingPot,
    number: "01",
    title: "From counter to kitchen.",
    description:
      "A connected order flow that helps your team see what’s next, prepare together, and keep customers in the loop.",
    label: "REAL-TIME ORDER MANAGEMENT",
  },
  {
    icon: ScanLine,
    number: "02",
    title: "Less typing. More doing.",
    description:
      "Upload a purchase receipt, review the extracted details, and add verified ingredients to your stock.",
    label: "RECEIPT & INVENTORY",
  },
  {
    icon: BarChart3,
    number: "03",
    title: "A plan for the next rush.",
    description:
      "Review a daily-average estimate based on accepted orders to help plan ingredient use.",
    label: "INTELLIGENT STOCK PLANNING",
  },
  {
    icon: Sprout,
    number: "04",
    title: "Good food, less waste.",
    description:
      "Keep an eye on expiry dates, prioritise what to use first, and understand where food is being wasted.",
    label: "EXPIRY & WASTE MANAGEMENT",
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
    tag: "Front counter",
    image: "/images/customer/hero-burger.webp",
    title: "Orders in one flow",
    text: "Table QR and counter orders land in one queue your whole team can see.",
    caption: "Every order, from the table to the pass, in one place.",
  },
  {
    tag: "Kitchen",
    image: "/images/customer/carbonara.webp",
    title: "Prepare together",
    text: "Know what to cook next and keep customers updated as orders move along.",
    caption: "A shared view of what’s cooking and what’s next.",
  },
  {
    tag: "Stockroom",
    image: "/images/cafe-morning.webp",
    title: "Stock that keeps up",
    text: "Scan purchase receipts and let recipes draw ingredients down as you sell.",
    caption: "Ingredients that stay in step with what you serve.",
  },
  {
    tag: "Expiry & waste",
    image: "/images/customer/brownie.webp",
    title: "Use it before you lose it",
    text: "See what expires first and learn where food is being wasted.",
    caption: "Less waste, and good food that gets served.",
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
  const aboutTrackRef = useRef<HTMLUListElement>(null);
  const [aboutIndex, setAboutIndex] = useState(0);

  const goToAbout = (index: number) => {
    const track = aboutTrackRef.current;
    const next = Math.max(0, Math.min(aboutSlides.length - 1, index));
    setAboutIndex(next);
    const cards = track ? (Array.from(track.children) as HTMLElement[]) : [];
    if (!track || !cards[next]) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollTo({
      left: cards[next].offsetLeft - cards[0].offsetLeft,
      behavior: reduce ? "auto" : "smooth",
    });
  };

  const onAboutScroll = () => {
    const track = aboutTrackRef.current;
    if (!track) return;
    const atEnd = track.scrollLeft >= track.scrollWidth - track.clientWidth - 4;
    const cards = Array.from(track.children) as HTMLElement[];
    const distance = (card: HTMLElement) =>
      Math.abs(card.offsetLeft - cards[0].offsetLeft - track.scrollLeft);
    let nearest = 0;
    cards.forEach((card, i) => {
      if (distance(card) < distance(cards[nearest])) nearest = i;
    });
    // At the end of the track the last cards can't reach the left edge,
    // so keep a later index chosen with the arrows.
    setAboutIndex((current) => (atEnd && current > nearest ? current : nearest));
  };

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
          <section className="ks-about" id="about" aria-labelledby="about-title">
            <div className="ks-about-card">
              <div className="ks-about-head">
                <div>
                  <span className="ks-about-tag">How it fits together</span>
                  <h2 id="about-title">
                    Behind every great meal,
                    <br />
                    there’s a lot to <em>keep together.</em>
                  </h2>
                </div>
                <p>
                  Orders coming in. Ingredients running low. A busy team doing
                  their best. KitchenSync connects the moving parts of your
                  food business, from the front counter to the stockroom.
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
                <ul
                  className="ks-about-track"
                  ref={aboutTrackRef}
                  onScroll={onAboutScroll}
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
          </section>

          <section className="ks-features-section" id="features">
            <div className="ks-container">
              <div className="ks-section-heading">
                <div>
                  <h2>
                    A smoother day,
                    <br />
                    <em>from start to finish.</em>
                  </h2>
                </div>
                <p>
                  Four connected ways to care for your service,
                  <br className="ks-desktop-break" /> your stock, and the food
                  you create.
                </p>
              </div>
              <div className="ks-feature-grid">
                {features.map((feature) => (
                  <article className="ks-feature" key={feature.number}>
                    <div className="ks-feature-top">
                      <feature.icon size={29} strokeWidth={1.25} />
                      <span>{feature.number}</span>
                    </div>
                    <h3>{feature.title}</h3>
                    <p>{feature.description}</p>
                    <span className="ks-feature-label">{feature.label}</span>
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
