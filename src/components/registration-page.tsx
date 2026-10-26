"use client";

import Image from "next/image";
import Link from "next/link";
import { SignInContent } from "@/components/sign-in-dialog";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  ChefHat,
  ChevronDown,
  Coffee,
  Eye,
  EyeOff,
  Leaf,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

type Modal = "signin" | "privacy" | "terms" | null;
type FieldName =
  | "companyName"
  | "registrationNumber"
  | "businessType"
  | "ownerName"
  | "email"
  | "password"
  | "terms";
type Errors = Partial<Record<FieldName, string>>;

export default function RegistrationPage() {
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState("");
  const [modal, setModal] = useState<Modal>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const strength = [
    password.length >= 8,
    /[a-z]/.test(password) && /[A-Z]/.test(password),
    /\d/.test(password),
    /[^a-zA-Z0-9]/.test(password),
  ].filter(Boolean).length;

  function openModal(value: Modal) {
    setModal(value);
    dialogRef.current?.showModal();
  }

  function closeModal() {
    dialogRef.current?.close();
    setModal(null);
  }

  function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    const nextErrors: Errors = {};
    if (!value("companyName"))
      nextErrors.companyName = "Enter your business name.";
    if (!value("registrationNumber"))
      nextErrors.registrationNumber = "Enter your registration number.";
    if (!value("businessType"))
      nextErrors.businessType = "Choose your business type.";
    if (!value("ownerName")) nextErrors.ownerName = "Enter your full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value("email")))
      nextErrors.email = "Enter a valid email address.";
    if (password.length < 8) nextErrors.password = "Use at least 8 characters.";
    if (!data.get("terms"))
      nextErrors.terms = "Please read and accept the terms to continue.";
    setErrors(nextErrors);
    setNotice("");
    const firstError = Object.keys(nextErrors)[0];
    if (firstError) {
      form.querySelector<HTMLElement>(`[name="${firstError}"]`)?.focus();
      return;
    }
    // Registration UI only: never save passwords or claim a workspace exists.
    setNotice(
      "Your details look good. Account registration is not available yet, so no account has been created and your details have not been saved.",
    );
  }

  function clearError(name: FieldName) {
    setErrors((current) => ({ ...current, [name]: undefined }));
    setNotice("");
  }

  const errorText = (name: FieldName) =>
    errors[name] ? (
      <span className="field-error" id={`${name}-error`}>
        {errors[name]}
      </span>
    ) : null;

  return (
    <div className="registration-scene">
      <div className="scene-texture" aria-hidden="true" />
      <header className="site-header">
        <Link className="brand" href="/" aria-label="KitchenSync home">
          <span className="brand-icon">
            <Coffee size={28} strokeWidth={1.5} />
          </span>
          <span>
            KitchenSync<span className="brand-period">.</span>
            <small>A LITTLE MORE IN SYNC.</small>
          </span>
        </Link>
        <div className="header-signin">
          <span>Already have an account?</span>
          <button onClick={() => openModal("signin")}>
            Sign in <ArrowUpRight size={15} />
          </button>
        </div>
      </header>

      <nav
        className="registration-back-nav"
        aria-label="Registration navigation"
      >
        <Link className="registration-back-link" href="/">
          <ArrowLeft size={15} aria-hidden="true" />
          Back to homepage
        </Link>
      </nav>

      <main className="registration-card">
        <section className="form-panel" aria-labelledby="registration-heading">
          <div className="form-panel-inner">
            <div className="eyebrow">
              <span /> COMPANY REGISTRATION
            </div>
            <h1 id="registration-heading">
              Good things
              <br />
              start <em>here.</em>
            </h1>
            <p className="form-intro">
              A space for your business. More time for your passion.
              <br className="desktop-break" /> Let’s get your kitchen in sync.
            </p>

            <form
              className="registration-form"
              onSubmit={submitRegistration}
              noValidate
            >
              <div className="form-field">
                <label htmlFor="companyName">Business name</label>
                <div
                  className={`input-wrap ${errors.companyName ? "input-invalid" : ""}`}
                >
                  <Building2 size={17} />
                  <input
                    id="companyName"
                    name="companyName"
                    placeholder="e.g. The Daily Grind Café"
                    autoComplete="organization"
                    maxLength={150}
                    required
                    aria-invalid={!!errors.companyName}
                    aria-describedby={
                      errors.companyName ? "companyName-error" : undefined
                    }
                    onChange={() => clearError("companyName")}
                  />
                </div>
                {errorText("companyName")}
              </div>

              <div className="field-row">
                <div className="form-field">
                  <label htmlFor="registrationNumber">
                    Business registration no.
                  </label>
                  <div
                    className={`input-wrap ${errors.registrationNumber ? "input-invalid" : ""}`}
                  >
                    <span className="hash-icon" aria-hidden="true">
                      #
                    </span>
                    <input
                      id="registrationNumber"
                      name="registrationNumber"
                      placeholder="e.g. 202601012345"
                      maxLength={40}
                      autoCapitalize="characters"
                      required
                      aria-invalid={!!errors.registrationNumber}
                      aria-describedby={
                        errors.registrationNumber
                          ? "registrationNumber-error"
                          : undefined
                      }
                      onChange={() => clearError("registrationNumber")}
                    />
                  </div>
                  {errorText("registrationNumber")}
                </div>
                <div className="form-field">
                  <label htmlFor="businessType">Business type</label>
                  <div
                    className={`input-wrap select-wrap ${errors.businessType ? "input-invalid" : ""}`}
                  >
                    <Coffee size={17} />
                    <select
                      id="businessType"
                      name="businessType"
                      defaultValue=""
                      required
                      aria-invalid={!!errors.businessType}
                      aria-describedby={
                        errors.businessType ? "businessType-error" : undefined
                      }
                      onChange={() => clearError("businessType")}
                    >
                      <option value="" disabled>
                        Select type
                      </option>
                      <option value="cafe">Café / Coffee shop</option>
                      <option value="restaurant">Restaurant</option>
                      <option value="bakery">Bakery / Patisserie</option>
                      <option value="food-stall">
                        Food stall / Food truck
                      </option>
                      <option value="catering">Catering / Cloud kitchen</option>
                      <option value="other">Other food business</option>
                    </select>
                    <ChevronDown className="select-chevron" size={14} />
                  </div>
                  {errorText("businessType")}
                </div>
              </div>

              <div className="form-divider">
                <span>AND A LITTLE ABOUT YOU</span>
                <span />
              </div>

              <div className="field-row owner-row">
                <div className="form-field">
                  <label htmlFor="ownerName">Your full name</label>
                  <div
                    className={`input-wrap ${errors.ownerName ? "input-invalid" : ""}`}
                  >
                    <UserRound size={17} />
                    <input
                      id="ownerName"
                      name="ownerName"
                      placeholder="e.g. Alex Tan"
                      autoComplete="name"
                      maxLength={120}
                      required
                      aria-invalid={!!errors.ownerName}
                      aria-describedby={
                        errors.ownerName ? "ownerName-error" : undefined
                      }
                      onChange={() => clearError("ownerName")}
                    />
                  </div>
                  {errorText("ownerName")}
                </div>
                <div className="form-field">
                  <label htmlFor="email">Email address</label>
                  <div
                    className={`input-wrap ${errors.email ? "input-invalid" : ""}`}
                  >
                    <Mail size={17} />
                    <input
                      id="email"
                      name="email"
                      type="email"
                      placeholder="you@yourbusiness.com"
                      autoComplete="email"
                      maxLength={254}
                      spellCheck={false}
                      required
                      aria-invalid={!!errors.email}
                      aria-describedby={
                        errors.email ? "email-error" : undefined
                      }
                      onChange={() => clearError("email")}
                    />
                  </div>
                  {errorText("email")}
                </div>
              </div>

              <div className="form-field password-field">
                <label htmlFor="password">Password</label>
                <div
                  className={`input-wrap ${errors.password ? "input-invalid" : ""}`}
                >
                  <LockKeyhole size={17} />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Create a strong password"
                    autoComplete="new-password"
                    minLength={8}
                    maxLength={128}
                    required
                    value={password}
                    aria-invalid={!!errors.password}
                    aria-describedby={
                      errors.password ? "password-error" : "password-help"
                    }
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearError("password");
                    }}
                  />
                  <button
                    className="password-toggle"
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {errorText("password")}
                <div className="password-help" id="password-help">
                  <span>At least 8 characters. Make it your own.</span>
                  {password && (
                    <span
                      className="password-strength"
                      aria-label={`Password strength: ${strength < 2 ? "weak" : strength < 4 ? "good" : "strong"}`}
                    >
                      <i className={strength >= 1 ? "filled" : ""} />
                      <i className={strength >= 2 ? "filled" : ""} />
                      <i className={strength >= 3 ? "filled" : ""} />
                      <i className={strength >= 4 ? "filled" : ""} />
                    </span>
                  )}
                </div>
              </div>

              <div className="terms-section">
                <div className="terms-row">
                  <input
                    id="terms"
                    name="terms"
                    type="checkbox"
                    aria-label="I agree to the Terms of Service and Privacy Policy"
                    required
                    aria-invalid={!!errors.terms}
                    aria-describedby={errors.terms ? "terms-error" : undefined}
                    onChange={() => clearError("terms")}
                  />
                  <label htmlFor="terms">I agree to the </label>
                  <button type="button" onClick={() => openModal("terms")}>
                    Terms of Service
                  </button>
                  <span> and </span>
                  <button type="button" onClick={() => openModal("privacy")}>
                    Privacy Policy
                  </button>
                  <span>.</span>
                </div>
                {errorText("terms")}
              </div>

              <button className="create-button" type="submit">
                Create my workspace <ArrowRight size={18} />
              </button>
              {notice && (
                <div className="registration-notice" role="status">
                  <ShieldCheck size={20} />
                  <p>{notice}</p>
                </div>
              )}
              <p className="form-reassurance">
                <ShieldCheck size={14} /> Your business. Your workspace. Just
                your team.
              </p>
            </form>
          </div>
          <svg
            className="paper-edge"
            viewBox="0 0 60 1000"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M0 0H30C8 105 8 145 30 250S52 395 30 500S8 645 30 750S52 895 30 1000H0Z" />
          </svg>
        </section>

        <aside className="story-panel" aria-label="Welcome to KitchenSync">
          <Image
            src="/images/cafe-morning.webp"
            alt="A cappuccino and fresh croissant on a wooden table in a warmly lit café"
            fill
            sizes="(max-width: 760px) 100vw, 50vw"
            preload
            className="cafe-image"
          />
          <div className="photo-shade" />
          <div className="story-top">
            <span className="story-monogram">
              <Leaf size={19} strokeWidth={1.5} />
            </span>
            <span>FOR THE LOVE OF GOOD FOOD.</span>
          </div>
          <div className="story-copy">
            <div className="story-kicker">
              <span /> LESS CHAOS. MORE CREATING.
            </div>
            <h2>
              Made with passion.
              <br />
              Managed with
              <br />
              <em>a little more ease.</em>
            </h2>
            <p>
              From the first order to the last ingredient,
              <br />
              bring every part of your business together.
            </p>
            <div className="story-features">
              <span>
                <Check size={13} /> Orders in sync
              </span>
              <span>
                <Check size={13} /> Smarter stock
              </span>
              <span>
                <Check size={13} /> Less waste
              </span>
            </div>
          </div>
          <div className="story-bottom">
            <span>YOUR NEXT CHAPTER STARTS HERE</span>
            <span className="story-down">
              <ArrowDown size={16} />
            </span>
          </div>
        </aside>
      </main>

      <footer className="site-footer">
        <span>
          © {new Date().getFullYear()} KitchenSync. Made for your everyday.
        </span>
        <span className="footer-note">
          <ChefHat size={14} strokeWidth={1.4} /> A happier kitchen starts with
          a little sync.
        </span>
        <div>
          <button onClick={() => openModal("privacy")}>Privacy</button>
          <span>·</span>
          <button onClick={() => openModal("terms")}>Terms</button>
        </div>
      </footer>

      <dialog
        ref={dialogRef}
        className="account-dialog"
        aria-labelledby="account-dialog-heading"
        onCancel={() => setModal(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeModal();
        }}
      >
        <button
          className="dialog-close"
          onClick={closeModal}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
        {modal === "signin" ? (
          <SignInContent
            headingId="account-dialog-heading"
            onRegister={closeModal}
          />
        ) : (
          <>
            <ShieldCheck className="dialog-coffee" size={28} />
            <p className="eyebrow">KITCHENSYNC</p>
            <h2 id="account-dialog-heading">
              {modal === "terms" ? "Terms of Service" : "Your privacy matters."}
            </h2>
            <p className="dialog-description">
              This is a preview of the KitchenSync registration experience.
            </p>
            <div className="policy-content">
              {modal === "terms" ? (
                <>
                  <p>
                    Account registration and workspace creation are not
                    available in this preview. Submitting the form will validate
                    your entries without creating an account.
                  </p>
                  <p>
                    Final service terms will be provided before registration
                    becomes available.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    The registration form in this preview does not send or save
                    the business details, email address, or password you enter.
                  </p>
                  <p>
                    Account data handling and the complete privacy policy will
                    be provided before registration becomes available.
                  </p>
                </>
              )}
            </div>
            <button className="create-button" onClick={closeModal}>
              Back to registration <ArrowRight size={17} />
            </button>
          </>
        )}
      </dialog>
    </div>
  );
}
