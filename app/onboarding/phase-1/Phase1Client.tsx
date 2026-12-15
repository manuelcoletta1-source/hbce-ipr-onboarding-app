"use client";

import { useState } from "react";

import EmailOtpVerification from "@/components/EmailOtpVerification";
import PhoneOtpVerification from "@/components/PhoneOtpVerification";

export default function IprContactRegistrationPage({contactsOnly = false}: {contactsOnly?: boolean} = {}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  const [certificate, setCertificate] =
    useState<Record<string, unknown> | null>(null);

  const [issuing, setIssuing] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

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

  async function issueCertificate() {
    if (
      contactsOnly ||
      issuing ||
      certificate ||
      !contactVerified ||
      !firstName.trim() ||
      !lastName.trim()
    ) return;

    setIssuing(true);
    setMessage("");

    try {
      const response = await fetch(
        "/api/onboarding/gate-01",
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            firstName,
            lastName
          })
        }
      );

      const data = await response.json();

      if (
        response.status !== 201 ||
        data.status !== "CERTIFICATE_ISSUED" ||
        !data.certificate
      ) {
        setMessage(
          "Emissione non confermata: " + data.status
        );
        return;
      }

      setCertificate(data.certificate);
      setMessage("Certificato 01 emesso.");
    } catch {
      setMessage(
        "Emissione non confermata dal server."
      );
    } finally {
      setIssuing(false);
    }
  }

  function downloadCertificate() {
    if (!certificate) return;

    const blob = new Blob(
      [JSON.stringify(certificate, null, 2)],
      { type: "application/json" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "HBCE-IPR-CERT-01.json";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setDownloaded(true);
  }

  return (
    <main className="hbce-container">
      <section className="hbce-card">
        <p className="hbce-kicker">
          HERMETICUM B.C.E. / IPR
        </p>

        <h1>Registrazione IPR</h1>

        <p>
          {contactsOnly ? "Gate 01 di 06: verifica dei contatti autorizzati al collaudo. Nessuna emissione." : "Gate 01 di 06: registrazione e certificazione."}
        </p>

        {!contactsOnly && <>
        <label className="hbce-field">
          <span>Nome</span>
          <input
            autoComplete="given-name"
            value={firstName}
            maxLength={100}
            disabled={issuing || !!certificate}
            onChange={(event) =>
              setFirstName(event.target.value)
            }
          />
        </label>

        <label className="hbce-field">
          <span>Cognome</span>
          <input
            autoComplete="family-name"
            value={lastName}
            maxLength={100}
            disabled={issuing || !!certificate}
            onChange={(event) =>
              setLastName(event.target.value)
            }
          />
        </label>

        </>}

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

            {!contactsOnly && !certificate && (
              <button
                type="button"
                className="hbce-btn hbce-btn--primary"
                disabled={
                  issuing ||
                  !firstName.trim() ||
                  !lastName.trim()
                }
                onClick={issueCertificate}
              >
                {issuing
                  ? "Emissione in corso..."
                  : "Emetti certificato 01"}
              </button>
            )}

            {certificate && (
              <>
                <h3>CERT-01 emesso dal server</h3>

                <button
                  type="button"
                  className="hbce-btn hbce-btn--primary"
                  onClick={downloadCertificate}
                >
                  Scarica certificato 01
                </button>

                {downloaded && (
                  <a
                    className="hbce-btn hbce-btn--primary"
                    href="/onboarding/fiscal"
                  >
                    Continua al Gate 02
                  </a>
                )}

                {downloaded && (
                  <p>
                    Download richiesto. Conserva il file:
                    sarà necessario per il Gate 02.
                    Continua al Gate 02 per acquisire
                    la tessera sanitaria.
                  </p>
                )}
              </>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
