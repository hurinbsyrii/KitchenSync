"use client";

import Link from "next/link";
import WorkspaceSidebar from "@/components/workspace-sidebar";
import { api } from "@/lib/backend/client";
import EmployeePhotoPicker from "./employee-photo-picker";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  Phone,
  ShieldCheck,
  UserPlus,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

const initialValues = {
  fullName: "",
  email: "",
  phone: "",
  password: "",
  confirmPassword: "",
};
type Field = keyof typeof initialValues;
type Errors = Partial<Record<Field, string>>;
const steps = ["Employee details", "Account access", "Confirmation"];

export default function EmployeeAccountPage() {
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<Errors>({});
  const [visible, setVisible] = useState(false);
  const [result, setResult] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [profilePicture, setProfilePicture] = useState("");
  const [photoPickerKey, setPhotoPickerKey] = useState(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [step, setStep] = useState(0);
  const submissionLock = useRef(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  const passwordReady = values.password.length >= 8;

  useEffect(() => {
    if (step === previousStep.current) return;
    previousStep.current = step;
    stepHeading.current?.focus();
  }, [step]);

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
    setProfilePicture("");
    setPhotoPickerKey((key) => key + 1);
    setStep(0);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionLock.current || preparingPhoto) return;
    const next: Errors = {};
    const phone = values.phone.trim();
    if (step === 0) {
      if (!values.fullName.trim())
        next.fullName = "Enter the employee’s full name.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
        next.email = "Enter a valid email address.";
      if (
        !/^[+\d\s().-]+$/.test(phone) ||
        !/^\d{7,15}$/.test(phone.replace(/\D/g, "")) ||
        (phone.match(/\+/g)?.length ?? 0) > 1 ||
        (phone.includes("+") && !phone.startsWith("+"))
      )
        next.phone = "Enter a valid phone number, including the country code.";
    } else {
      if (!passwordReady) next.password = "Use at least 8 characters.";
      if (!values.confirmPassword)
        next.confirmPassword = "Confirm the temporary password.";
      else if (values.password !== values.confirmPassword)
        next.confirmPassword = "The passwords do not match.";
    }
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
    if (step === 0) {
      setStep(1);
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
        ...(profilePicture ? { profilePicture } : {}),
      });
      setResult(
        response.status === "created"
          ? "Employee account created and linked to your company. Share the temporary password privately."
          : response.status === "pending_confirmation"
            ? "If this email can be registered, the employee must confirm it and then sign in."
            : "The account was created, but company linking is pending. Ask the employee to sign in to finish setup.",
      );
      setValues((current) => ({
        ...current,
        password: "",
        confirmPassword: "",
      }));
      setVisible(false);
      setStep(2);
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
            <ChevronRight size={13} aria-hidden="true" />
            <Link href="/dashboard?tab=team">Team</Link>
            <ChevronRight size={13} aria-hidden="true" />
            <strong aria-current="page">Add employee</strong>
          </nav>
          <span className="employee-owner-badge">
            <ShieldCheck size={14} aria-hidden="true" /> Owner access
          </span>
        </header>

        <main id="employee-main" className="employee-main employee-create">
          <Link href="/dashboard?tab=team" className="employee-back">
            <ArrowLeft size={16} aria-hidden="true" /> Back to Team
          </Link>

          <div className="employee-setup">
            <div className="employee-setup-rail">
              <div className="employee-setup-icon">
                <UserPlus size={21} aria-hidden="true" />
              </div>
              <h1>Add employee</h1>
              <ol aria-label="Account setup progress">
                {steps.map((label, index) => (
                  <li
                    key={label}
                    aria-current={index === step ? "step" : undefined}
                    data-complete={index < step}
                  >
                    <span aria-hidden="true">
                      {index < step ? <Check size={16} /> : index + 1}
                    </span>
                    {label}
                  </li>
                ))}
              </ol>
            </div>

            <div className="employee-setup-panel">
              <h2 ref={stepHeading} tabIndex={-1}>
                {steps[step]}
              </h2>
              {step === 2 ? (
                <>
                  <div className="employee-result" role="status">
                    <Check size={20} aria-hidden="true" />
                    <div>
                      <strong>{values.fullName.trim()}</strong>
                      <p>{result}</p>
                    </div>
                  </div>
                  <div className="employee-setup-actions">
                    <button
                      type="button"
                      className="employee-secondary-button"
                      onClick={reset}
                    >
                      Add another employee
                    </button>
                    <Link
                      href="/dashboard?tab=team"
                      className="employee-primary-button"
                    >
                      View Team <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </div>
                </>
              ) : (
                <form onSubmit={submit} noValidate>
                  {step === 0 ? (
                    <div className="employee-setup-fields">
                      <EmployeePhotoPicker
                        key={photoPickerKey}
                        profilePicture={profilePicture}
                        onPictureChange={setProfilePicture}
                        preparingPhoto={preparingPhoto}
                        onPreparingChange={setPreparingPhoto}
                      />
                      {input(
                        "fullName",
                        "Full name",
                        "e.g. Nur Aisyah",
                        UserRound,
                        {
                          autoComplete: "name",
                          maxLength: 120,
                        },
                      )}
                      <div className="employee-field-row">
                        {input(
                          "email",
                          "Email address",
                          "aisyah@example.com",
                          Mail,
                          {
                            type: "email",
                            autoComplete: "email",
                            maxLength: 254,
                          },
                        )}
                        {input(
                          "phone",
                          "Phone number",
                          "+60 12-345 6789",
                          Phone,
                          {
                            type: "tel",
                            autoComplete: "tel",
                            maxLength: 30,
                          },
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="employee-setup-fields">
                      <p className="employee-setup-help">
                        Set a temporary password for{" "}
                        <strong>{values.email.trim()}</strong>.
                      </p>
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
                      <div className="employee-setup-role">
                        <ShieldCheck size={20} aria-hidden="true" />
                        <div>
                          <strong>Employee</strong>
                          <p>Assigned automatically as their workspace role.</p>
                        </div>
                      </div>
                      {submissionError && (
                        <p className="employee-field-error" role="alert">
                          {submissionError}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="employee-setup-actions">
                    {step === 0 ? (
                      <button
                        type="button"
                        className="employee-secondary-button"
                        disabled={preparingPhoto}
                        onClick={reset}
                      >
                        Clear form
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="employee-secondary-button"
                        disabled={busy}
                        onClick={() => {
                          setErrors({});
                          setSubmissionError("");
                          setVisible(false);
                          setStep(0);
                        }}
                      >
                        Back
                      </button>
                    )}
                    <button
                      type="submit"
                      className="employee-primary-button"
                      disabled={busy || preparingPhoto}
                    >
                      {step === 0
                        ? "Next"
                        : busy
                          ? "Creating account…"
                          : "Create employee account"}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
