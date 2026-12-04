"use client";

import EmailOtpVerification from
  "@/components/EmailOtpVerification";

import PhoneOtpVerification from
  "@/components/PhoneOtpVerification";

import Link from "next/link";

import {
  useState,
  type FormEvent,
  type ChangeEvent
} from "react";

export default function RecoveryPage() {
  const [authorization, setAuthorization] =
    useState<unknown>(null);

  const [challenge, setChallenge] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [completed, setCompleted] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [email, setEmail] =
    useState("");

  const [phone, setPhone] =
    useState("");

  const [emailVerified, setEmailVerified] =
    useState(false);

  const [phoneVerified, setPhoneVerified] =
    useState(false);

  async function loadAuthorization(
    event: ChangeEvent<HTMLInputElement>
  ) {
    setAuthorization(null);
    setMessage("");

    const file = event.target.files?.[0];

    if (!file) return;

    if (
      file.size < 1 ||
      file.size > 14000
    ) {
      setMessage(
        "Dimensione del mandato non valida."
      );
      return;
    }

    try {
      const parsed = JSON.parse(
        await file.text()
      );

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        !parsed.payload ||
        typeof parsed.signature !== "string" ||
        typeof parsed.payloadSha256 !== "string"
      ) {
        throw new Error("INVALID");
      }

      setAuthorization(parsed);

      setMessage(
        "Mandato acquisito. Verifica server necessaria."
      );

    } catch {
      setMessage("Mandato non valido.");
    } finally {
      event.target.value = "";
    }
  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy || completed) return;

    if (
      !authorization ||
      !/^[A-Za-z0-9_-]{43}$/.test(challenge)
    ) {
      setMessage(
        "Inserire mandato e codice di recupero."
      );
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(
        "/api/onboarding/reconcile",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            authorization,
            challenge
          })
        }
      );

      const result = await response.json();

      if (
        response.status !== 201 ||
        result.ok !== true ||
        result.data?.status !==
          "RECOVERY_STARTED"
      ) {
        throw new Error("RECOVERY_DENIED");
      }

      setCompleted(true);

      setMessage(
        "Sessione di recupero autorizzata. " +
        "Sono necessarie nuove verifiche email e SMS."
      );

    } catch {
      setMessage(
        "Recupero non autorizzato o non disponibile. " +
        "Non ripetere automaticamente la richiesta."
      );
    } finally {
      setAuthorization(null);
      setChallenge("");
      setBusy(false);
    }
  }

  return (
    <main style={{
      maxWidth: 560,
      margin: "0 auto",
      padding: "32px 20px",
      fontFamily: "system-ui, sans-serif"
    }}>
      <p>HERMETICUM B.C.E.</p>

      <h1>Recupero posizione IPR</h1>

      <p>
        MATRIX-SIX · Continuità individuale
      </p>

      <p>
        Il recupero non crea una nuova
        posizione individuale. Richiede
        un mandato autorizzato e una nuova
        verifica dei recapiti.
      </p>

      {!completed && (
        <form onSubmit={submit}
          style={{
            display: "grid",
            gap: 20,
            marginTop: 24
          }}
        >
          <label>
            Mandato operatore HBCE
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={loadAuthorization}
              style={{
                display: "block",
                marginTop: 8,
                maxWidth: "100%"
              }}
            />
          </label>

          <label>
            Codice di recupero
            <input
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={43}
              value={challenge}
              disabled={busy}
              onChange={event =>
                setChallenge(
                  event.target.value
                )
              }
              style={{
                display: "block",
                marginTop: 8,
                width: "100%",
                padding: 12,
                fontSize: 16,
                boxSizing: "border-box"
              }}
            />
          </label>

          <button
            type="submit"
            disabled={
              busy ||
              !authorization ||
              challenge.length !== 43
            }
            style={{
              minHeight: 48,
              padding: 12,
              fontSize: 16
            }}
          >
            {busy
              ? "Verifica in corso"
              : "Autorizza recupero"}
          </button>
        </form>
      )}

      {completed && (
        <section style={{
          display: "grid",
          gap: 20,
          marginTop: 24
        }}>
          <h2>Riconciliazione dei recapiti</h2>

          <p>
            Utilizzare esclusivamente i recapiti
            autorizzati nel mandato HBCE.
          </p>

          <label>
            Indirizzo email
            <input
              type="email"
              autoComplete="email"
              value={email}
              disabled={emailVerified}
              onChange={event =>
                setEmail(event.target.value)
              }
              style={{
                display: "block",
                width: "100%",
                padding: 12,
                fontSize: 16,
                boxSizing: "border-box"
              }}
            />
          </label>

          <EmailOtpVerification
            emailValue={email}
            disabled={emailVerified}
            onVerified={() =>
              setEmailVerified(true)
            }
          />

          {emailVerified && (
            <>
              <label>
                Numero di telefono internazionale
                <input
                  type="tel"
                  autoComplete="tel"
                  placeholder="+39"
                  value={phone}
                  disabled={phoneVerified}
                  onChange={event =>
                    setPhone(event.target.value)
                  }
                  style={{
                    display: "block",
                    width: "100%",
                    padding: 12,
                    fontSize: 16,
                    boxSizing: "border-box"
                  }}
                />
              </label>

              <PhoneOtpVerification
                phoneValue={phone}
                disabled={phoneVerified}
                onVerified={() =>
                  setPhoneVerified(true)
                }
              />
            </>
          )}

          {emailVerified && phoneVerified && (
            <section>
              <h2>Verifiche OTP completate</h2>

              <p>
                Il Gate 02 verifichera la sessione
                server e il CERT-01 originale.
                Nessun nuovo CERT-01 viene emesso
                da questa schermata.
              </p>

              <Link href="/onboarding/fiscal">
                Prosegui al Gate 02
              </Link>
            </section>
          )}
        </section>
      )}

      <p role="status" aria-live="polite">
        {message}
      </p>

      <p>
        IPR · OPC · CCL · FAIL CLOSED
      </p>

      <p>
        Ambiente di qualificazione.
        Nessuna certificazione legale.
      </p>
    </main>
  );
}
