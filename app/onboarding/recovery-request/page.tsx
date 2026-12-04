"use client";

import Link from "next/link";

import {
  useState,
  useEffect,
  type ChangeEvent,
  type FormEvent
} from "react";

type Receipt = {
  request_id: string;
  status: "REQUEST_RECEIVED";
  expires_at: string;
  authorization_granted: false;
};

export default function CustomerRecoveryPage() {
  const [certificate, setCertificate] =
    useState<unknown>(null);

  const [fileName, setFileName] =
    useState("");

  const [message, setMessage] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [receipt, setReceipt] =
    useState<Receipt | null>(null);

  const [checking, setChecking] =
    useState(true);

  const [statusUnavailable, setStatusUnavailable] =
    useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function restore() {
      try {
        const response = await fetch(
          "/api/onboarding/recovery-status",
          {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal
          }
        );

        if (response.status === 401) return;

        if (!response.ok) {
          throw new Error("STATUS_UNAVAILABLE");
        }

        const result = await response.json();

        if (
          result.ok !== true ||
          result.data?.status !==
            "REQUEST_RECEIVED" ||
          result.data?.authorization_granted !==
            false ||
          typeof result.data?.request_id !==
            "string" ||
          typeof result.data?.expires_at !==
            "string" ||
          !Number.isFinite(
            Date.parse(result.data.expires_at)
          )
        ) {
          throw new Error("STATUS_INVALID");
        }

        if (!controller.signal.aborted) {
          setReceipt(result.data);
        }

      } catch {
        if (!controller.signal.aborted) {
          setStatusUnavailable(true);

          setMessage(
            "Impossibile consultare la richiesta. " +
            "Contatta l'assistenza HBCE."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setChecking(false);
        }
      }
    }

    void restore();

    return () => controller.abort();
  }, []);

  async function loadCertificate(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];

    setCertificate(null);
    setFileName("");
    setMessage("");

    if (!file) return;

    try {
      if (
        file.size < 1 ||
        file.size > 16384
      ) {
        throw new Error("INVALID_SIZE");
      }

      const parsed = JSON.parse(
        await file.text()
      );

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed) ||
        parsed.payload?.protocol !==
          "HBCE-IPR-RELEASE-v4" ||
        parsed.payload?.gate !== 1 ||
        typeof parsed.signature !== "string" ||
        typeof parsed.payloadSha256 !== "string"
      ) {
        throw new Error("INVALID_CERTIFICATE");
      }

      setCertificate(parsed);
      setFileName(file.name);

      setMessage(
        "Certificato acquisito. " +
        "La validita sara verificata da HBCE."
      );

    } catch {
      setMessage(
        "Seleziona il certificato CERT-01 " +
        "ricevuto durante la registrazione."
      );
    } finally {
      event.target.value = "";
    }
  }

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy || receipt || !certificate) return;

    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(
        "/api/onboarding/recovery-request",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(certificate)
        }
      );

      const result = await response.json();

      if (
        response.status !== 201 ||
        result.ok !== true ||
        result.data?.status !==
          "REQUEST_RECEIVED" ||
        result.data?.authorization_granted !==
          false ||
        typeof result.data?.request_id !==
          "string" ||
        typeof result.data?.expires_at !==
          "string" ||
        !Number.isFinite(
          Date.parse(result.data.expires_at)
        )
      ) {
        throw new Error("REQUEST_DENIED");
      }

      setReceipt(result.data);
      setCertificate(null);
      setFileName("");

    } catch {
      setMessage(
        "Richiesta non confermata. " +
        "Potrebbe essere gia presente " +
        "una richiesta attiva. " +
        "Non ripetere automaticamente " +
        "l'operazione."
      );
    } finally {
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

      <h1>Riprendi la registrazione IPR</h1>

      <p>
        Recupera la registrazione gia iniziata,
        senza creare una nuova posizione.
      </p>

      {checking && (
        <p role="status">
          Verifica delle richieste precedenti...
        </p>
      )}

      {!checking &&
        !statusUnavailable &&
        !receipt && (
        <form
          onSubmit={submit}
          style={{
            display: "grid",
            gap: 20,
            marginTop: 24
          }}
        >
          <label>
            Certificato CERT-01

            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={loadCertificate}
              style={{
                display: "block",
                marginTop: 12,
                maxWidth: "100%",
                fontSize: 16
              }}
            />
          </label>

          {fileName && (
            <p>
              File selezionato: {fileName}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !certificate}
            style={{
              minHeight: 48,
              padding: 12,
              fontSize: 16
            }}
          >
            {busy
              ? "Verifica in corso"
              : "Richiedi recupero"}
          </button>
        </form>
      )}

      {receipt && (
        <section
          role="status"
          style={{
            marginTop: 24,
            border: "1px solid currentColor",
            borderRadius: 12,
            padding: 20,
            overflowWrap: "anywhere"
          }}
        >
          <h2>Richiesta ricevuta</h2>

          <p>
            La richiesta e stata registrata
            correttamente.
          </p>

          <p>
            Riferimento: {receipt.request_id}
          </p>

          <p>
            Scadenza: {
              new Date(
                receipt.expires_at
              ).toLocaleString("it-IT", {
                timeZone: "Europe/Rome"
              })
            }
          </p>

          <p>
            Stato: in attesa di autorizzazione.
          </p>

          <p>
            Nessun nuovo IPR e stato emesso.
            L'accesso non e ancora autorizzato.
          </p>
        </section>
      )}

      <p role="status" aria-live="polite">
        {message}
      </p>

      <Link href="/onboarding">
        Torna alla registrazione
      </Link>

      <p>MATRIX-SIX · Continuita individuale</p>

      <p>
        Ambiente di qualificazione tecnica.
      </p>
    </main>
  );
}
