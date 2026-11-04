"use client";

import Link from "next/link";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  Coffee,
  Eye,
  EyeOff,
  Info,
  LockKeyhole,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UserRound,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

const initialValues = {
  fullName: "",
  email: "",
  phone: "",
  password: "",
  confirmPassword: "",
};
type Field = keyof typeof initialValues;
type Errors = Partial<Record<Field, string>>;

export default function EmployeeAccountPage() {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<Errors>({});
  const [visible, setVisible] = useState(false);
  const [result, setResult] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [busy, setBusy] = useState(false);
  const submissionLock = useRef(false);
  const initials = values.fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const passwordReady = values.password.length >= 8;

  function update(field: Field, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(field === "password" ? { confirmPassword: undefined } : {}),
    }));
    setResult("");
    setSubmissionError("");
  }

  function reset() {
    setValues(initialValues);
    setErrors({});
    setResult("");
    setSubmissionError("");
    setVisible(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current) return;
    const next: Errors = {};
    if (!values.fullName.trim())
      next.fullName = "Enter the employee’s full name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
      next.email = "Enter a valid email address.";
    const phone = values.phone.trim();
    if (
      !/^[+\d\s().-]+$/.test(phone) ||
      !/^\d{7,15}$/.test(phone.replace(/\D/g, "")) ||
      (phone.match(/\+/g)?.length ?? 0) > 1 ||
      (phone.includes("+") && !phone.startsWith("+"))
    )
      next.phone = "Enter a valid phone number, including the country code.";
    if (!passwordReady) next.password = "Use at least 8 characters.";
    if (!values.confirmPassword)
      next.confirmPassword = "Confirm the temporary password.";
    else if (values.password !== values.confirmPassword)
      next.confirmPassword = "The passwords do not match.";
    setErrors(next);
    setResult("");
    setSubmissionError("");
    const firstError = Object.keys(next)[0];
    if (firstError) {
      event.currentTarget
        .querySelector<HTMLElement>(`[name="${firstError}"]`)
        ?.focus();
      return;
    }
    submissionLock.current = true;
    setBusy(true);
    try {
      const response = await api<{
        status: "created" | "pending_confirmation" | "pending_membership";
      }>("employees/create", {
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        phone,
        password: values.password,
      });
      setResult(
        response.status === "created"
          ? "Employee account created and linked to your company. Share the temporary password privately."
          : response.status === "pending_confirmation"
            ? "If this email can be registered, the employee must confirm it and then sign in. For an existing account, use an invitation link."
            : "The account was created, but company linking is pending. Ask the employee to sign in to finish setup.",
      );
      setValues((current) => ({
        ...current,
        password: "",
        confirmPassword: "",
      }));
      setVisible(false);
    } catch (error) {
      setSubmissionError(
        error instanceof Error
          ? error.message
          : "Could not create the employee account.",
      );
    } finally {
      submissionLock.current = false;
      setBusy(false);
    }
  }

  function input(
    field: Field,
    label: string,
    placeholder: string,
    Icon: typeof UserRound,
    options: { type?: string; autoComplete?: string; maxLength?: number } = {},
  ) {
    const isPassword = field === "password" || field === "confirmPassword";
    return (
      <div className="employee-field">
        <label htmlFor={`employee-${field}`}>
          {label} <span aria-hidden="true">*</span>
        </label>
        <div
          className={`employee-input ${errors[field] ? "employee-input-error" : ""}`}
        >
          <Icon size={18} aria-hidden="true" />
          <input
            id={`employee-${field}`}
            name={field}
            type={
              isPassword
                ? visible
                  ? "text"
                  : "password"
                : (options.type ?? "text")
            }
            placeholder={placeholder}
            autoComplete={options.autoComplete}
            maxLength={options.maxLength ?? 128}
            required
            disabled={busy}
            value={values[field]}
            onChange={(event) => update(field, event.target.value)}
            aria-invalid={!!errors[field]}
            aria-describedby={
              errors[field]
                ? `${field}-error`
                : field === "password"
                  ? "employee-password-help"
                  : field === "email"
                    ? "employee-email-help"
                    : undefined
            }
          />
          {field === "password" && (
            <button
              type="button"
              className="employee-password-toggle"
              onClick={() => setVisible(!visible)}
              aria-label={visible ? "Hide passwords" : "Show passwords"}
              aria-pressed={visible}
            >
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          )}
        </div>
        {errors[field] && (
          <p id={`${field}-error`} className="employee-field-error">
            {errors[field]}
          </p>
        )}
        {field === "email" && (
          <p id="employee-email-help" className="employee-field-help">
            They’ll use this email to sign in.
          </p>
        )}
        {field === "password" && (
          <p
            id="employee-password-help"
            className={`employee-field-help ${passwordReady ? "employee-password-ready" : ""}`}
          >
            <Check size={12} aria-hidden="true" /> At least 8 characters
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="employee-workspace">
      <a className="employee-skip" href="#employee-main">
        Skip to main content
      </a>
      <WorkspaceSidebar active="team" />

      <div className="employee-body">
        <header className="employee-topbar">
          <nav aria-label="Breadcrumb">
            <Link href="/dashboard">Dashboard</Link>
            <ChevronRight size={13} />
            <span>Team</span>
            <ChevronRight size={13} />
            <strong>Add employee</strong>
          </nav>
          <span className="employee-owner-badge">
            <ShieldCheck size={14} /> Owner access
          </span>
        </header>
        <main id="employee-main" className="employee-main">
          <Link href="/dashboard" className="employee-back">
            <ArrowLeft size={15} /> Back to dashboard
          </Link>
          <div className="employee-heading">
            <div>
              <p className="employee-eyebrow">GROW YOUR TEAM</p>
              <h1>
                A little more <em>together.</em>
              </h1>
              <p>Create an employee account and get your people in sync.</p>
            </div>
            <span className="employee-heading-icon">
              <UserPlus size={28} strokeWidth={1.3} />
            </span>
          </div>
          <div className="employee-preview-note">
            <Info size={17} />
            <p>
              Sign in as the company owner to create an employee account. For an
              existing account,{" "}
              <Link href="/employees/invite">create an invitation</Link>.
            </p>
          </div>

          <div className="employee-layout">
            <form
              className="employee-form-card"
              onSubmit={submit}
              onReset={reset}
              noValidate
            >
              <div className="employee-card-heading">
                <span className="employee-section-icon">
                  <UserRound size={20} />
                </span>
                <div>
                  <h2>Employee details</h2>
                  <p>A few details to welcome someone new.</p>
                </div>
                <span className="employee-required-note">* Required</span>
              </div>
              <div className="employee-form-content">
                {input("fullName", "Full name", "e.g. Nur Aisyah", UserRound, {
                  autoComplete: "name",
                  maxLength: 120,
                })}
                <div className="employee-field-row">
                  {input("email", "Email address", "aisyah@example.com", Mail, {
                    type: "email",
                    autoComplete: "email",
                    maxLength: 254,
                  })}
                  {input("phone", "Phone number", "+60 12-345 6789", Phone, {
                    type: "tel",
                    autoComplete: "tel",
                    maxLength: 30,
                  })}
                </div>
                <div className="employee-section-divider">
                  <span className="employee-section-icon">
                    <LockKeyhole size={19} />
                  </span>
                  <div>
                    <h2>Account access</h2>
                    <p>Set up their sign-in details.</p>
                  </div>
                </div>
                <div className="employee-field-row">
                  {input(
                    "password",
                    "Temporary password",
                    "Create a temporary password",
                    LockKeyhole,
                    { autoComplete: "new-password" },
                  )}
                  {input(
                    "confirmPassword",
                    "Confirm password",
                    "Re-enter the password",
                    LockKeyhole,
                    { autoComplete: "new-password" },
                  )}
                </div>
                <div className="employee-role">
                  <span className="employee-role-icon">
                    <ShieldCheck size={22} strokeWidth={1.5} />
                  </span>
                  <div>
                    <span className="employee-role-label">ACCOUNT ROLE</span>
                    <strong>Employee</strong>
                    <p>Assigned automatically to the new team member.</p>
                  </div>
                  <span className="employee-role-lock">
                    <LockKeyhole size={13} /> Fixed role
                  </span>
                </div>
                {result && (
                  <div className="employee-result" role="status">
                    <Check size={20} />
                    <div>
                      <strong>Account setup</strong>
                      <p>{result}</p>
                    </div>
                  </div>
                )}
                {submissionError && (
                  <p className="employee-field-error" role="alert">
                    {submissionError}
                  </p>
                )}
              </div>
              <div className="employee-form-footer">
                <span>
                  <LockKeyhole size={13} /> For your company’s team
                </span>
                <div>
                  <button
                    type="reset"
                    className="employee-secondary-button"
                    disabled={busy}
                  >
                    Clear form
                  </button>
                  <button
                    type="submit"
                    className="employee-primary-button"
                    disabled={busy}
                  >
                    {busy ? "Creating account…" : "Create employee account"}{" "}
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            </form>

            <aside
              className="employee-detail-column"
              aria-label="Account preview and guidance"
            >
              <section className="employee-profile-card">
                <div className="employee-profile-top">
                  <span>ACCOUNT PREVIEW</span>
                  <Sparkles size={16} />
                </div>
                <div className="employee-profile-avatar">
                  {initials || <UserRound size={32} strokeWidth={1.3} />}
                </div>
                <h2>{values.fullName.trim() || "Your new teammate"}</h2>
                <p className="employee-profile-email">
                  {values.email.trim() || "Their email will appear here"}
                </p>
                <span className="employee-profile-role">
                  <span /> Employee
                </span>
                <div className="employee-company-link">
                  <Building2 size={18} />
                  <div>
                    Your company<small>Linked to the owner’s company</small>
                  </div>
                  <LockKeyhole size={14} />
                </div>
              </section>
              <section className="employee-guide">
                <span className="employee-guide-icon">
                  <Coffee size={23} strokeWidth={1.4} />
                </span>
                <h2>A warm welcome goes a long way.</h2>
                <p>
                  Double-check their email and phone number before creating the
                  account.
                </p>
                <div>
                  <ShieldCheck size={17} />
                  <p>
                    Share temporary credentials privately with your employee.
                  </p>
                </div>
              </section>
              <p className="employee-detail-note">
                One team. One workspace.
                <br />A little more in sync.
              </p>
            </aside>
          </div>
          <footer className="employee-page-footer">
            <span>KitchenSync · Made for your everyday.</span>
            <span>
              <Coffee size={13} /> Better, together.
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
