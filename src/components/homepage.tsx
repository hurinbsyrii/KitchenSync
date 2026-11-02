"use client";

import Image from "next/image";
import Link from "next/link";
import SignInDialog from "@/components/sign-in-dialog";
import "@/app/homepage.css";
import { useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChefHat,
  ChevronDown,
  CircleCheck,
  Coffee,
  CookingPot,
  Leaf,
  Menu,
  PackageCheck,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Store,
  UtensilsCrossed,
  Wheat,
  X,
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
      "Upload a purchase receipt, review the AI-extracted details, and add verified ingredients to your stock.",
    label: "AI RECEIPT & INVENTORY",
  },
  {
    icon: BarChart3,
    number: "03",
    title: "A plan for the next rush.",
    description:
      "Turn sales and ingredient usage into demand forecasts and restocking suggestions you can review.",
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
      "The planned system gives each company its own workspace, staff access, menu offerings, prices, images, and stock records. A shared dish catalog can sit behind these offerings while each company manages its own version.",
  },
  {
    question: "How does receipt scanning update my stock?",
    answer:
      "The planned flow uses AI to extract purchase information from an uploaded receipt. An employee checks and corrects the results first. Only verified purchases should be added to inventory.",
  },
  {
    question: "Does AI make purchasing decisions for me?",
    answer:
      "No. Stock forecasts and restocking quantities are recommendations for the owner or authorised staff to review. They are designed to support purchasing decisions, with your team staying in control.",
  },
  {
    question: "Can I use the full system today?",
    answer:
      "This is a preview of the KitchenSync concept. You can explore the homepage, company registration form, and a same-browser ordering flow. Account creation, shared live ordering, inventory, and AI services are still being developed and are not connected yet.",
  },
];

export default function Homepage() {
  const [mobileNav, setMobileNav] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>("orders");
  const [orderStage, setOrderStage] = useState(0);
  const stages = ["Confirmed", "Preparing", "Ready"];

  return (
    <div className="ks-home" id="top">
      <a className="ks-skip" href="#main-content">
        Skip to content
      </a>
      <div className="ks-topline">
        <span>Good food. Thoughtful planning. A little more ease.</span>
        <span>
          <Leaf size={12} /> Made for the way you serve.
        </span>
      </div>
      <header className="ks-header">
        <Link className="brand" href="/" aria-label="KitchenSync home">
          <span className="brand-icon">
            <Coffee size={28} strokeWidth={1.5} />
          </span>
          <span>
            KitchenSync<span className="brand-period">.</span>
            <small>A LITTLE MORE IN SYNC.</small>
          </span>
        </Link>
        <nav
          className={`ks-nav ${mobileNav ? "ks-nav-open" : ""}`}
          aria-label="Main navigation"
        >
          <a href="#about" onClick={() => setMobileNav(false)}>
            Our purpose
          </a>
          <a href="#features" onClick={() => setMobileNav(false)}>
            Features
          </a>
          <a href="#how-it-works" onClick={() => setMobileNav(false)}>
            How it works
          </a>
          <a href="#faq" onClick={() => setMobileNav(false)}>
            FAQs
          </a>
<<<<<<< HEAD
          <Link href="/inventory" onClick={() => setMobileNav(false)}>
            Inventory
=======
          <Link href="/customer" onClick={() => setMobileNav(false)}>
            Order food
>>>>>>> c9a4b397f89906d7e6d9e65c472f8b27b952cfa3
          </Link>
        </nav>
        <div className="ks-header-actions">
          <button
            className="ks-signin-button"
            type="button"
            aria-haspopup="dialog"
            onClick={() => {
              setMobileNav(false);
              setSignInOpen(true);
            }}
          >
            Sign in <ArrowUpRight size={14} />
          </button>
          <Link href="/register" className="ks-button ks-header-cta">
            Get started <ArrowUpRight size={15} />
          </Link>
          <button
            className="ks-menu-button"
            aria-label={mobileNav ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileNav}
            onClick={() => setMobileNav(!mobileNav)}
          >
            {mobileNav ? <X size={23} /> : <Menu size={23} />}
          </button>
        </div>
      </header>

      <SignInDialog open={signInOpen} onClose={() => setSignInOpen(false)} />

      <main id="main-content">
        <section className="ks-hero ks-container" aria-labelledby="hero-title">
          <div className="ks-hero-copy">
            <div className="ks-eyebrow">
              <span /> A FRESH WAY TO RUN YOUR KITCHEN
            </div>
            <h1 id="hero-title">
              Your passion.
              <br />
              Your kitchen.
              <br />
              <em>A little more in sync.</em>
            </h1>
            <p>
              Good food deserves a smoother day. Bring your orders, ingredient
              stock, and team together, so you can focus on what you love to
              serve.
            </p>
            <div className="ks-hero-actions">
              <Link className="ks-button" href="/register">
                Register your business <ArrowUpRight size={17} />
              </Link>
              <a className="ks-text-link" href="#workflow">
                Explore the workflow <ArrowRight size={16} />
              </a>
            </div>
            <div className="ks-hero-note">
              <span className="ks-preview-dot" /> A look at what we’re building.
              Registration is a preview.
            </div>
            <div className="ks-hero-promises">
              <span>
                <Check size={14} /> Your own workspace
              </span>
              <span>
                <Check size={14} /> Your team in control
              </span>
            </div>
          </div>
          <div className="ks-hero-visual">
            <div className="ks-photo-frame">
              <Image
                src="/images/cafe-morning.webp"
                alt="Fresh coffee and a croissant in a warmly lit neighbourhood café"
                fill
                preload
                sizes="(max-width: 760px) 90vw, 46vw"
                className="ks-hero-photo"
              />
              <div className="ks-photo-label">
                <span /> MORE ROOM FOR WHAT YOU LOVE.
              </div>
            </div>
            <div className="ks-photo-stamp">
              <Sprout size={25} strokeWidth={1.3} />
              <span>
                LESS WASTE.
                <br />
                MORE GOOD.
              </span>
            </div>
            <div className="ks-floating-note">
              <span className="ks-note-icon">
                <ChefHat size={24} strokeWidth={1.4} />
              </span>
              <div>
                <span>A calmer kind of service.</span>
                <strong>
                  From the first order
                  <br />
                  to the last ingredient.
                </strong>
              </div>
              <ArrowUpRight size={17} />
            </div>
            <span className="ks-photo-caption">
              FOR THE PEOPLE BEHIND EVERY GOOD MEAL.
            </span>
          </div>
        </section>

        <div className="ks-businesses ks-container">
          <span>
            FOR YOUR KIND
            <br />
            OF KITCHEN
          </span>
          <div>
            <Coffee size={19} strokeWidth={1.3} /> Cafés & coffee shops
          </div>
          <div>
            <UtensilsCrossed size={18} strokeWidth={1.3} /> Restaurants
          </div>
          <div>
            <Wheat size={19} strokeWidth={1.3} /> Bakeries
          </div>
          <div>
            <Store size={18} strokeWidth={1.3} /> Food stalls & more
          </div>
        </div>

        <section className="ks-about ks-container" id="about">
          <div className="ks-eyebrow">
            <span /> A LITTLE LESS CHAOS
          </div>
          <h2>
            Behind every great meal,
            <br />
            there’s a lot to <em>keep together.</em>
          </h2>
          <div className="ks-about-bottom">
            <p>
              Orders coming in. Ingredients running low. A busy team doing their
              best. KitchenSync is being built to connect the moving parts of
              your food business, from the front counter to the stockroom.
            </p>
            <span className="ks-about-signature">
              <Coffee size={23} strokeWidth={1.2} /> Thoughtfully connected.
              <br />
              Simply managed.
            </span>
          </div>
        </section>

        <section className="ks-features-section" id="features">
          <div className="ks-container">
            <div className="ks-section-heading">
              <div>
                <div className="ks-eyebrow">
                  <span /> ONE CONNECTED SYSTEM
                </div>
                <h2>
                  A smoother day,
                  <br />
                  <em>from start to finish.</em>
                </h2>
              </div>
              <p>
                Four connected ways to care for your service,
                <br className="ks-desktop-break" /> your stock, and the food you
                create.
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
              <div className="ks-eyebrow">
                <span /> A GLIMPSE OF THE EVERYDAY
              </div>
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
              <div className="ks-eyebrow">
                <span /> START SMALL. BRING IT TOGETHER. <span />
              </div>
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
            <div className="ks-eyebrow">
              <span /> A FEW THINGS TO KNOW
            </div>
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
          <div className="ks-eyebrow">MORE SPACE FOR YOUR PASSION.</div>
          <h2>
            Your next chapter,
            <br />
            <em>a little more in sync.</em>
          </h2>
          <p>For the business you’re growing and the food you love to make.</p>
          <Link className="ks-button" href="/register">
            Register your business <ArrowUpRight size={17} />
          </Link>
          <span>Explore the company registration preview.</span>
        </section>
      </main>

      <footer className="ks-footer ks-container">
        <div>
          <Link className="brand" href="/" aria-label="KitchenSync home">
            <span className="brand-icon">
              <Coffee size={24} strokeWidth={1.5} />
            </span>
            <span>
              KitchenSync<span className="brand-period">.</span>
              <small>A LITTLE MORE IN SYNC.</small>
            </span>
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
