"use client";

import Image from "next/image";
import { Banknote } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  CheckoutPaymentMethod,
  DiningBill,
} from "@/lib/restaurant-payment";
import { formatMoney } from "./catalog";
import { onlineBankLinks } from "./online-bank-links";

const methods = [
  {
    id: "counter",
    title: "Pay at the counter",
    logo: null,
  },
  {
    id: "fpx",
    title: "FPX",
    logo: { src: "/images/payments/fpx.png", width: 100, height: 55 },
  },
  {
    id: "qr",
    title: "DuitNow QR",
    logo: { src: "/images/payments/duitnow-qr.png", width: 46, height: 48 },
  },
] as const;

const qrDuration = 5 * 60;

function PaymentQr({
  image,
  totalCents,
}: {
  image: string;
  totalCents: number;
}) {
  const [attempt, setAttempt] = useState(0);
  const [remaining, setRemaining] = useState(qrDuration);
  useEffect(() => {
    const expiresAt = Date.now() + qrDuration * 1000;
    const interval = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) window.clearInterval(interval);
    }, 250);
    return () => window.clearInterval(interval);
  }, [attempt]);
  const time = [Math.floor(remaining / 60), remaining % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  return (
    <div className="ks-payment-panel">
      <div className="ks-payment-qr-head">
        <strong>Scan QR to pay · {formatMoney(totalCents)}</strong>
        <span role="timer" aria-label="QR display time remaining">
          {time}
        </span>
      </div>
      {remaining > 0 ? (
        <>
          <Image
            src={image}
            width={220}
            height={220}
            unoptimized
            alt="Restaurant payment QR"
          />
          <p>
            Check the recipient and enter the amount in your banking app. Return
            here after paying. Staff confirm payment.
          </p>
        </>
      ) : (
        <>
          <p role="status">
            QR display expired. If you already paid, let staff know so they can
            confirm it.
          </p>
          <button
            className="ks-customer-button ks-button-outline"
            type="button"
            onClick={() => {
              setRemaining(qrDuration);
              setAttempt((current) => current + 1);
            }}
          >
            Show QR again
          </button>
        </>
      )}
    </div>
  );
}

export function BillPaymentMethod({
  method,
  setMethod,
  disabled,
}: {
  method: CheckoutPaymentMethod;
  setMethod: (method: CheckoutPaymentMethod) => void;
  disabled: boolean;
}) {
  return (
    <section className="ks-payment-card" aria-labelledby="bill-payment-title">
      <h3 id="bill-payment-title">Payment method</h3>
      <fieldset
        className="ks-payment-choices"
        aria-labelledby="bill-payment-title"
        disabled={disabled}
      >
        {methods.map(({ id, title, logo }) => (
          <label key={id} className="ks-payment-method">
            <span className="ks-payment-method-mark" aria-hidden="true">
              {logo ? (
                <Image {...logo} alt="" />
              ) : (
                <span className="ks-payment-method-icon">
                  <Banknote size={22} />
                </span>
              )}
            </span>
            <span className="ks-payment-method-name">{title}</span>
            <input
              type="radio"
              name="bill-payment"
              value={id}
              checked={method === id}
              onChange={() => setMethod(id)}
            />
          </label>
        ))}
      </fieldset>
    </section>
  );
}

export function BillPaymentDetails({
  bill,
  onBankSelected,
}: {
  bill: DiningBill;
  onBankSelected: () => void;
}) {
  const [bank, setBank] = useState("");
  const settings = bill.paymentDetails;
  const isBankPayment = bill.paymentMethod === "fpx";

  function chooseBank(name: string) {
    setBank(name);
    const selected = onlineBankLinks.find((item) => item.name === name);
    if (!selected) return;
    window.open(selected.url, "_blank", "noopener,noreferrer");
    onBankSelected();
  }

  if (bill.paymentMethod === "counter") {
    return (
      <p className="ks-payment-note">
        Please pay the total at the counter. This bill updates after staff
        confirm payment.
      </p>
    );
  }
  return (
    <section
      className="ks-payment-card"
      aria-labelledby="table-bill-details-title"
    >
      <h3 id="table-bill-details-title">
        {isBankPayment ? "Pay with FPX" : "Pay with DuitNow QR"}
      </h3>
      {!settings ||
      !(isBankPayment ? settings.accountNumber : settings.qrImage) ? (
        <p role="status">
          Payment details are unavailable. Ask staff to help you settle this
          bill.
        </p>
      ) : isBankPayment ? (
        <div className="ks-payment-panel">
          <dl className="ks-payment-recipient">
            <div>
              <dt>Recipient bank</dt>
              <dd>{settings.bankName}</dd>
            </div>
            <div>
              <dt>Account holder</dt>
              <dd>{settings.accountName}</dd>
            </div>
            <div>
              <dt>Account number</dt>
              <dd>{settings.accountNumber}</dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>{formatMoney(bill.amountDueCents)}</dd>
            </div>
          </dl>
          <label>
            <strong>Choose your bank</strong>
            <select
              value={bank}
              onChange={(event) => chooseBank(event.currentTarget.value)}
              aria-describedby="table-bill-bank-note"
            >
              <option value="">Select a bank</option>
              {onlineBankLinks.map(({ name }) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <p id="table-bill-bank-note">
            Selecting a bank opens its website in a new tab. Transfer the amount
            shown above and let staff know so they can confirm payment.
          </p>
        </div>
      ) : (
        <PaymentQr image={settings.qrImage} totalCents={bill.amountDueCents} />
      )}
    </section>
  );
}
