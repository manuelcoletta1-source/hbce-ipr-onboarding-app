"use client";

import { useState } from "react";
import Link from "next/link";

import EmailOtpVerification from "@/components/EmailOtpVerification";
import PhoneOtpVerification from "@/components/PhoneOtpVerification";

export default function IprContactRegistrationPage() {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  const [emailVerified, setEmailVerified] =
    useState(false);

  const [phoneVerified, setPhoneVerified] =
    useState(false);

  const [contactVerified, setContactVerified] =
    useState(false);

  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");

  async function confirmContactSession() {
    if (checking) return;

    setChecking(true);
    setContactVerified(false);
    setMessage("");

    try {
      const response = await fetch(
        "/api/onboarding/contact-status",
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store"
        }
      );

      const data = await response.json();

      if (
        response.status !== 200 ||
        data.contact_verified !== true ||
        data.identity_verified !== false ||
        data.ipr_issuance_authorized !== false ||
        data.joker_c2_access !== "DENIED"
      ) {
        setMessage(
          "Sessione di contatto non confermata."
        );
        return;
      }

      setContactVerified(true);
      setMessage(
        "Contatti confermati dal server. Identificazione ancora necessaria."
      );
    } catch {
      setMessage(
        "Verifica temporaneamente non disponibile."
      );
    } finally {
      setChecking(false);
    }
  }

  return (
    <main className="hbce-container">
      <section className="hbce-card">
        <p className="hbce-kicker">
          HERMETICUM B.C.E. / IPR
        </p>

        <h1>Registrazione IPR</h1>

        <p>
          Passaggio 1 di 4: verifica dei contatti.
        </p>

        {!contactVerified && (
          <>
            <label className="hbce-field">
              <span>Indirizzo email</span>

              <input
                type="email"
                autoComplete="email"
                value={email}
                disabled={emailVerified}
                onChange={(event) =>
                  setEmail(event.target.value)
                }
              />
            </label>

            <EmailOtpVerification
              key={email}
              emailValue={email}
              disabled={emailVerified}
              onVerified={(payload) => {
                if (
                  payload.email_verified === true &&
                  payload.email === email.trim().toLowerCase()
                ) {
                  setEmailVerified(true);
                }
              }}
            />

            {emailVerified && (
              <>
                <label className="hbce-field">
                  <span>Numero di telefono</span>

                  <input
                    type="tel"
                    autoComplete="tel"
                    placeholder="+39"
                    value={phone}
                    disabled={phoneVerified}
                    onChange={(event) =>
                      setPhone(event.target.value)
                    }
                  />
                </label>

                <PhoneOtpVerification
                  key={phone}
                  phoneValue={phone}
                  disabled={phoneVerified}
                  onVerified={(payload) => {
                    if (
                      payload.phone_verified === true &&
                      payload.phone_number ===
                        phone.replace(/\s+/g, "").trim()
                    ) {
                      setPhoneVerified(true);
                    }
                  }}
                />
              </>
            )}
          </>
        )}

        <button
          type="button"
          className="hbce-btn hbce-btn--primary"
          disabled={checking}
          onClick={confirmContactSession}
        >
          {checking
            ? "Verifica sessione..."
            : "Conferma stato registrazione"}
        </button>

        {message && (
          <p role="status">{message}</p>
        )}

        {contactVerified && (
          <section className="hbce-card hbce-card--soft">
            <h2>Contatti verificati</h2>

            <p>
              Prossimo passaggio: identificazione
              mediante fonte autorizzata.
            </p>

            <p>
              Accesso JOKER-C2 non ancora autorizzato.
            </p>

            <Link
              href="/onboarding/identification"
              className="hbce-btn hbce-btn--primary"
            >
              Continua con l'identificazione
            </Link>
          </section>
        )}
      </section>
    </main>
  );
}
