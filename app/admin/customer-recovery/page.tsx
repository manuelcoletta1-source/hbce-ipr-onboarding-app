"use client";

import {
  useState,
  type FormEvent
} from "react";

type RecoveryRequest = {
  request_id: string;
  requested_at: string;
  expires_at: string;
  status: "REQUEST_RECEIVED";
};

export default function CustomerRecoveryAdminPage() {
  const [credential, setCredential] =
    useState("");

  const [requests, setRequests] =
    useState<RecoveryRequest[]>([]);

  const [loaded, setLoaded] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  async function loadRequests(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy) return;

    setLoaded(false);
    setRequests([]);
    setMessage("");

    if (
      !/^[A-Za-z0-9_-]{43}$/.test(credential)
    ) {
      setMessage("Credenziale non valida.");
      setCredential("");
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(
        "/api/admin/customer-recovery",
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            Authorization: "Bearer " + credential
          }
        }
      );

      const result = await response.json();

      if (
        response.status !== 200 ||
        result.ok !== true ||
        result.scope !==
          "RECOVERY_QUEUE_READ_ONLY" ||
        result.approval_authorized !== false ||
        !Array.isArray(result.requests) ||
        result.requests.length > 100
      ) {
        throw new Error("ADMIN_ACCESS_DENIED");
      }

      const rows = result.requests;

      for (const row of rows) {
        if (
          !row ||
          typeof row.request_id !== "string" ||
          row.status !== "REQUEST_RECEIVED" ||
          typeof row.requested_at !== "string" ||
          typeof row.expires_at !== "string" ||
          !Number.isFinite(
            Date.parse(row.requested_at)
          ) ||
          !Number.isFinite(
            Date.parse(row.expires_at)
          )
        ) {
          throw new Error("ADMIN_RESPONSE_INVALID");
        }
      }

      setRequests(rows);
      setLoaded(true);

      setMessage(
        "Consultazione autorizzata."
      );

    } catch {
      setRequests([]);
      setLoaded(false);

      setMessage(
        "Accesso negato o servizio non disponibile."
      );

    } finally {
      setCredential("");
      setBusy(false);
    }
  }

  function closeView() {
    setCredential("");
    setRequests([]);
    setLoaded(false);
    setMessage("Consultazione terminata.");
  }

  function formatDate(value: string) {
    return new Date(value).toLocaleString(
      "it-IT",
      { timeZone: "Europe/Rome" }
    );
  }

  return (
    <main style={{
      maxWidth: 960,
      margin: "0 auto",
      padding: "32px 20px",
      fontFamily: "system-ui, sans-serif"
    }}>
      <p>HERMETICUM B.C.E.</p>

      <h1>CYBERGLOBAL</h1>

      <h2>Console amministrativa HBCE</h2>

      <p>
        MATRIX-SIX · Gestione richieste
        di continuita individuale.
      </p>

      <p>
        Ambiente di qualificazione.
        Consultazione esclusivamente in lettura.
      </p>

      {!loaded && (
        <form
          onSubmit={loadRequests}
          style={{
            display: "grid",
            gap: 16,
            maxWidth: 440
          }}
        >
          <label>
            Credenziale operatore

            <input
              type="password"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={43}
              disabled={busy}
              value={credential}
              onChange={event =>
                setCredential(event.target.value)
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
              busy || credential.length !== 43
            }
            style={{
              minHeight: 48,
              padding: 12
            }}
          >
            {busy
              ? "Verifica in corso"
              : "Consulta richieste"}
          </button>
        </form>
      )}

      {loaded && (
        <section>
          <h2>Registro richieste di recupero</h2>

          <p>
            Richieste visualizzate: {requests.length}
          </p>

          {requests.length === 0 && (
            <p>
              Nessuna richiesta attiva da esaminare.
            </p>
          )}

          {requests.map(row => (
            <article
              key={row.request_id}
              style={{
                border: "1px solid currentColor",
                borderRadius: 12,
                padding: 16,
                marginBottom: 16,
                overflowWrap: "anywhere"
              }}
            >
              <h3>Richiesta di recupero IPR</h3>

              <p>
                Riferimento: {row.request_id}
              </p>

              <p>
                Ricevuta: {
                  formatDate(row.requested_at)
                }
              </p>

              <p>
                Scadenza: {
                  formatDate(row.expires_at)
                }
              </p>

              <p>
                Stato: in attesa di revisione.
              </p>

              <p>
                Autorizzazione: NON CONCESSA.
              </p>
            </article>
          ))}

          <button
            type="button"
            onClick={closeView}
            style={{
              minHeight: 48,
              padding: 12
            }}
          >
            Chiudi consultazione
          </button>
        </section>
      )}

      <p role="status" aria-live="polite">
        {message}
      </p>

      <p>
        OPC · AUDIT FIRST · FAIL CLOSED
      </p>

      <p>
        Emissione mandati e certificati disabilitata.
      </p>
    </main>
  );
}
