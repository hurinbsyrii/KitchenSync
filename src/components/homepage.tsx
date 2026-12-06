"use client";

import Image from "next/image";
import Link from "next/link";
import BrandLogo, { brandFontVariable } from "@/components/brand-logo";
import RollingLabel from "@/components/rolling-label";
import { DM_Sans, Jost } from "next/font/google";
import SignInDialog from "@/components/sign-in-dialog";
import IsoBlocks from "@/components/iso-art";
import "@/app/homepage.css";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Asterisk,
  Leaf,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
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
  const [headerHidden, setHeaderHidden] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const lastScrollY = useRef(0);
  const afterHeroRef = useRef<HTMLDivElement>(null);
  const [aboutIndex, setAboutIndex] = useState(0);
  const [activeFeature, setActiveFeature] = useState(0);
  const [openFaq, setOpenFaq] = useState(0);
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
                <div className="ks-cols-track">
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

          <section
            className={`ks-workflow ks-container ${aboutFont.variable}`}
            id="workflow"
            aria-labelledby="workflow-title"
          >
            <div className="ks-bento">
              <div className="ks-bento-track">
                <Link
                  href="/register"
                  className="ks-bento-card ks-bento-orders"
                >
                  <div className="ks-bento-top">
                    <h3>
                      Orders, All
                      <br />
                      In One Flow
                    </h3>
                    <ArrowUpRight className="ks-bento-arrow" size={30} />
                  </div>
                  <svg
                    className="ks-bento-art ks-bento-rings"
                    viewBox="0 0 220 200"
                    fill="none"
                    aria-hidden="true"
                  >
                    {Array.from({ length: 9 }, (_, i) => (
                      <ellipse
                        key={i}
                        cx="110"
                        cy={28 + i * 18}
                        rx="104"
                        ry="22"
                        stroke="currentColor"
                        vectorEffect="non-scaling-stroke"
                      />
                    ))}
                  </svg>
                  <ul className="ks-bento-tags">
                    {[
                      "dine-in",
                      "table QR",
                      "kitchen board",
                      "order status",
                      "ready alerts",
                      "recipe deduction",
                    ].map((tag) => (
                      <li key={tag}>{tag}</li>
                    ))}
                  </ul>
                </Link>

                <Link href="/register" className="ks-bento-card ks-bento-stock">
                  <div className="ks-bento-top">
                    <h3>
                      Stock, Always
                      <br />
                      Up To Date
                    </h3>
                    <ArrowUpRight className="ks-bento-arrow" size={30} />
                  </div>
                  <svg
                    className="ks-bento-art ks-bento-planet"
                    viewBox="0 0 300 260"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      cx="150"
                      cy="110"
                      r="72"
                      stroke="currentColor"
                      vectorEffect="non-scaling-stroke"
                    />
                    <ellipse
                      cx="150"
                      cy="150"
                      rx="140"
                      ry="54"
                      stroke="currentColor"
                      vectorEffect="non-scaling-stroke"
                    />
                    <ellipse
                      cx="150"
                      cy="150"
                      rx="104"
                      ry="36"
                      stroke="currentColor"
                      vectorEffect="non-scaling-stroke"
                    />
                    <path
                      d="M10 150 v40 a140 54 0 0 0 280 0 v-40"
                      stroke="currentColor"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <p className="ks-bento-note">
                    Scan receipts, check
                    <br />
                    the details, and keep
                    <br />
                    every shelf counted.
                  </p>
                </Link>

                <Link
                  href="/register"
                  className="ks-bento-card ks-bento-expiry"
                >
                  <div className="ks-bento-top">
                    <h3>
                      Expiry, Before
                      <br />
                      It’s Waste
                    </h3>
                    <ArrowUpRight className="ks-bento-arrow" size={30} />
                  </div>
                  <IsoBlocks
                    className="ks-bento-art ks-bento-cubes"
                    boxes={[
                      [0, 0, 1, 1, 1, 1],
                      [1, 1, 0, 1, 2, 1],
                      [2, 0, 0, 1, 1, 2],
                    ]}
                    fills={["#f1f1ee", "#f1f1ee", "#f1f1ee"]}
                    strokeWidth={1}
                  />
                  <ul className="ks-bento-tags">
                    {["expiry dates", "use first", "waste log", "restock"].map(
                      (tag) => (
                        <li key={tag}>{tag}</li>
                      ),
                    )}
                  </ul>
                </Link>

                <div className="ks-bento-card ks-bento-helper">
                  <h3>
                    Your Kitchen’s
                    <br />
                    Quiet Helper
                  </h3>
                  <IsoBlocks
                    className="ks-bento-art ks-bento-steps"
                    boxes={[
                      [0, 0, 0, 1, 1, 1],
                      [1, 0, 0, 1, 1, 2],
                      [2, 0, 0, 1, 1, 3],
                      [3, 0, 0, 1, 1, 4],
                    ]}
                    stroke="#1a2c1d"
                    strokeWidth={1}
                    fills={["#4d6b50", "#243b27", "#1a2c1d"]}
                  />
                </div>
              </div>

              <Link href="/register" className="ks-bento-card ks-bento-main">
                <div className="ks-bento-top">
                  <h2 id="workflow-title">
                    Everything Has
                    <br />
                    Its Place.
                  </h2>
                  <ArrowUpRight className="ks-bento-arrow" size={44} />
                </div>
                <IsoBlocks
                  className="ks-bento-art ks-bento-blocks"
                  boxes={[
                    [0, 0, 0, 1, 1, 1],
                    [1, 0, 0, 1, 1, 1],
                    [2, 0, 0, 1, 1, 1],
                    [0, 1, 0, 1, 1, 1],
                    [1, 1, 0, 1, 1, 1],
                    [0, 2, 0, 1, 1, 1],
                    [0, 0, 1, 1, 1, 1],
                    [1, 0, 1, 1, 1, 1],
                    [0, 1, 1, 1, 1, 1],
                    [0, 0, 2, 1, 1, 1],
                  ]}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  fills={["#243b27", "#243b27", "#243b27"]}
                />
                <div className="ks-bento-bottom">
                  <p>
                    One calm place for orders, stock and expiry,{" "}
                    <mark>without the spreadsheets</mark> and guesswork.
                  </p>
                  <span className="ks-bento-icons" aria-hidden="true">
                    <ShoppingBag size={17} strokeWidth={1.8} />
                    <PackageCheck size={17} strokeWidth={1.8} />
                    <Leaf size={17} strokeWidth={1.8} />
                  </span>
                </div>
              </Link>
            </div>
          </section>

          <section
            className={`ks-steps-section ${aboutFont.variable}`}
            id="how-it-works"
            aria-labelledby="steps-title"
          >
            <div className="ks-container">
              <p className="ks-steps-eyebrow">How it works</p>
              <h2 id="steps-title">A simpler rhythm, in three little steps.</h2>
              <ol className="ks-steps-grid">
                <li className="ks-step-card ks-step-photo">
                  <Image
                    src="/images/steps/setup.webp"
                    alt=""
                    fill
                    sizes="(max-width: 900px) 100vw, 33vw"
                  />
                  <div className="ks-step-bottom">
                    <h3>
                      Set up your kitchen
                      <br />
                      in a few minutes.
                    </h3>
                    <Link href="/register" className="ks-step-cta">
                      Get Started for Free
                      <span aria-hidden="true">
                        <ArrowRight size={15} />
                      </span>
                    </Link>
                  </div>
                </li>

                <li className="ks-step-card ks-step-photo">
                  <Image
                    src="/images/steps/flow.webp"
                    alt=""
                    fill
                    sizes="(max-width: 900px) 100vw, 33vw"
                  />
                  <div className="ks-step-glass" aria-hidden="true">
                    <div className="ks-step-glass-copy">
                      <span className="ks-step-glass-label">
                        <i /> Today
                      </span>
                      <strong>
                        42<small> orders</small>
                      </strong>
                      <span>+8 from yesterday</span>
                      <small>Sample data, for illustration.</small>
                    </div>
                    <div className="ks-step-gauge">
                      <svg viewBox="0 0 120 120">
                        {Array.from({ length: 22 }, (_, i) => {
                          const angle = 135 + i * (270 / 21);
                          const rad = (angle * Math.PI) / 180;
                          const on = i < 19;
                          return (
                            <line
                              key={i}
                              x1={60 + Math.cos(rad) * 46}
                              y1={60 + Math.sin(rad) * 46}
                              x2={60 + Math.cos(rad) * 56}
                              y2={60 + Math.sin(rad) * 56}
                              stroke={
                                on
                                  ? `hsl(${88 - i * 3.2} 62% ${58 - i * 0.6}%)`
                                  : "#ffffff40"
                              }
                              strokeWidth="5"
                              strokeLinecap="round"
                            />
                          );
                        })}
                      </svg>
                      <span>
                        86%
                        <small>stock on hand</small>
                      </span>
                    </div>
                    <em className="ks-step-badge">+12%</em>
                  </div>
                  <div className="ks-step-caption">
                    <span>Daily Flow</span>
                    <span>Orders · Stock · Recipes</span>
                  </div>
                </li>

                <li className="ks-step-card ks-step-plain">
                  <h3>Plan Ahead</h3>
                  <p>
                    Review restock suggestions, watch expiry dates, and learn
                    from your sales and waste records.
                  </p>
                  <Image
                    className="ks-step-plant"
                    src="/images/steps/plan.png"
                    alt=""
                    fill
                    sizes="(max-width: 900px) 100vw, 33vw"
                  />
                </li>
              </ol>
            </div>
          </section>

          <section
            className={`ks-faq ks-container ${aboutFont.variable}`}
            id="faq"
            aria-labelledby="faq-title"
          >
            <div className="ks-faq-side">
              <p className="ks-faq-label">
                <svg viewBox="0 0 3 3" aria-hidden="true">
                  <rect x="0" y="0" width="1" height="1" />
                  <rect x="2" y="0" width="1" height="1" />
                  <rect x="1" y="1" width="1" height="1" />
                  <rect x="0" y="2" width="1" height="1" />
                  <rect x="2" y="2" width="1" height="1" />
                </svg>
                Got Questions?
              </p>
              <div className="ks-faq-card">
                <h3>Ready when you are</h3>
                <p>
                  Set up your kitchen and explore every feature at your own
                  pace.
                </p>
                <Link href="/register" className="ks-faq-card-cta">
                  Get Started
                  <span aria-hidden="true">
                    <ArrowUpRight size={15} />
                  </span>
                </Link>
              </div>
            </div>
            <div className="ks-faq-main">
              <h2 id="faq-title">
                Frequently
                <br />
                asked questions
              </h2>
              <div className="ks-faq-list">
                {faqs.map((faq, i) => {
                  const open = openFaq === i;
                  return (
                    <div
                      key={faq.question}
                      className={`ks-faq-item ${open ? "is-open" : ""}`}
                    >
                      <h3 className="ks-faq-q">
                        <button
                          type="button"
                          id={`faq-q-${i}`}
                          aria-expanded={open}
                          aria-controls={`faq-a-${i}`}
                          onClick={() => setOpenFaq(open ? -1 : i)}
                        >
                          {faq.question}
                          <span className="ks-faq-toggle" aria-hidden="true" />
                        </button>
                      </h3>
                      <div
                        className="ks-faq-a"
                        id={`faq-a-${i}`}
                        role="region"
                        aria-labelledby={`faq-q-${i}`}
                        inert={!open}
                      >
                        <div>
                          <p>{faq.answer}</p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className={`ks-footer ${aboutFont.variable}`}>
        <Image
          src="/images/footer/fog.jpg"
          alt=""
          fill
          sizes="100vw"
          className="ks-footer-photo"
        />
        <div className="ks-footer-inner ks-container">
          <div className="ks-footer-brand">
            <Link className="brand" href="/" aria-label="KitchenSync home">
              <BrandLogo />
            </Link>
            <p>
              Helping food businesses keep orders, stock, and their team in
              sync.
            </p>
          </div>
          <nav className="ks-footer-cols" aria-label="Footer navigation">
            <div>
              <h3>Product</h3>
              <ul>
                <li>
                  <a href="#features">Features</a>
                </li>
                <li>
                  <a href="#workflow">Inside KitchenSync</a>
                </li>
                <li>
                  <a href="#how-it-works">How it works</a>
                </li>
                <li>
                  <a href="#faq">FAQs</a>
                </li>
              </ul>
            </div>
            <div>
              <h3>Account</h3>
              <ul>
                <li>
                  <Link href="/register">Register</Link>
                </li>
                <li>
                  <button type="button" onClick={() => setSignInOpen(true)}>
                    Sign in
                  </button>
                </li>
              </ul>
            </div>
            <div>
              <h3>More</h3>
              <ul>
                <li>
                  <a href="#about">About</a>
                </li>
                <li>
                  <a href="#top">Back to top</a>
                </li>
              </ul>
            </div>
          </nav>
        </div>
        <p className="ks-footer-copy">
          © 2026 KitchenSync · Workshop II product concept
        </p>
      </footer>
    </div>
  );
}
