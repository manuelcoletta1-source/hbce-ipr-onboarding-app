"use client";

import { useState } from "react";
import policy from "@/lib/ipr-gate05-policy.json";

export default function Gate05Page() {
  const [file, setFile] =
    useState<File | null>(null);

  const [accepted, setAccepted] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [status, setStatus] =
    useState("");

  const [issued, setIssued] = useState<{
    certificate: Record<string, unknown>;
    ipr_id: string;
    ipr_card_id: string;
    card_serial: string;
    card_sha256: string;
  } | null>(null);

  function download(
    name: string,
    data: unknown
  ) {
    const url = URL.createObjectURL(
      new Blob(
        [JSON.stringify(data, null, 2)],
        { type: "application/json" }
      )
    );

    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(
      () => URL.revokeObjectURL(url),
      1000
    );
  }

  async function submit() {
    if (!file || !accepted || busy) return;

    setBusy(true);
    setStatus("");

    try {
      if (file.size < 1 || file.size > 32768) {
        setStatus("Certificato non valido.");
        return;
      }

      const certificate =
        JSON.parse(await file.text());

      const response = await fetch(
        "/api/onboarding/gate-05",
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            certificate,
            policyAccepted: accepted,
            policyVersion: policy.version,
            policySha256: policy.sourceManifestSha256
          })
        }
      );

      const result = await response.json();

      if (
        response.status === 201 &&
        result.status === "CERTIFICATE_ISSUED" &&
        result.certificate05_issued === true &&
        result.ipr_card_issued === true &&
        result.certificate?.payload?.gate === 5 &&
        typeof result.ipr_id === "string" &&
        typeof result.ipr_card_id === "string" &&
        typeof result.card_serial === "string" &&
        typeof result.card_sha256 === "string"
      ) {
        setIssued({
          certificate: result.certificate,
          ipr_id: result.ipr_id,
          ipr_card_id: result.ipr_card_id,
          card_serial: result.card_serial,
          card_sha256: result.card_sha256
        });

        setStatus(
          "Carta IPR e CERT-05 emessi."
        );
        return;
      }

      if (
        response.status === 202 &&
        result.certificate04_verified === true &&
        result.policy_acceptance_persisted === true &&
        result.status === "HUMAN_REVIEW_REQUIRED"
      ) {
        setStatus(
          "Richiesta registrata: " +
          result.request_id + ". CERT-04 verificato. " +
          "Necessaria autorizzazione umana " +
          "prima dell'emissione della Carta IPR."
        );
        return;
      }

      setStatus(
        result.status ?? "Verifica non confermata."
      );

    } catch {
      setStatus("Richiesta non confermata.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">
          HBCE IPR · GATE 05 DI 06
        </p>

        <h1 className="hbce-title">
          Certificazione operativa IPR
        </h1>

        <p className="hbce-lead">
          Verifica CERT-04 e accettazione
          delle policy H.B.C.E.
        </p>
      </section>

      <section className="hbce-card">

        <label className="hbce-field">
          <span>Certificato 04 obbligatorio</span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={event =>
              setFile(
                event.target.files?.[0] ?? null
              )
            }
          />
        </label>

        <div className="hbce-field">
          <a href="/legal" target="_blank"
             rel="noreferrer">
            Condizioni e limiti legali
          </a>

          <a href="/privacy" target="_blank"
             rel="noreferrer">
            Informazioni sulla privacy
          </a>

          <a href="/security" target="_blank"
             rel="noreferrer">
            Policy di sicurezza
          </a>
        </div>

        <p className="hbce-mono">
          Policy: {policy.version}
        </p>

        <label className="hbce-check">
          <input
            type="checkbox"
            checked={accepted}
            disabled={busy}
            onChange={event =>
              setAccepted(event.target.checked)
            }
          />

          <span>
            Dichiaro di aver letto e accettato
            le condizioni applicabili al percorso IPR.
          </span>
        </label>

        <button
          type="button"
          className="hbce-btn hbce-btn--primary"
          disabled={!file || !accepted || busy || issued !== null}
          onClick={submit}
        >
          {busy
            ? "Verifica in corso..."
            : "Verifica / aggiorna certificazione"}
        </button>

        {status && <p role="status">{status}</p>}

        <div className="hbce-divider" />

        <h2>Carta IPR e CERT-05</h2>

        {issued && (
          <section className="hbce-card hbce-card--success">

            <p>Identificativo IPR</p>
            <strong>{issued.ipr_id}</strong>

            <p>Carta IPR</p>
            <strong>{issued.ipr_card_id}</strong>

            <p>Numero seriale</p>
            <strong>{issued.card_serial}</strong>

            <p>SHA-256</p>
            <code style={{ overflowWrap: "anywhere" }}>
              {issued.card_sha256}
            </code>

            <button
              type="button"
              className="hbce-btn"
              onClick={() => download(
                "HBCE-IPR-CARD.json",
                {
                  ipr_id: issued.ipr_id,
                  ipr_card_id: issued.ipr_card_id,
                  card_serial: issued.card_serial,
                  card_sha256: issued.card_sha256,
                  certificate: issued.certificate
                }
              )}
            >
              Scarica Carta IPR
            </button>

            <button
              type="button"
              className="hbce-btn hbce-btn--primary"
              onClick={() => download(
                "HBCE-IPR-CERT-05.json",
                issued.certificate
              )}
            >
              Scarica CERT-05
            </button>

            <p>
              Conserva CERT-05 per l'accesso
              governato a JOKER-C2.
            </p>

            <a
              className="hbce-btn hbce-btn--primary"
              href="/onboarding/gate-06"
            >
              Continua al Gate 06 · IOSPACE
            </a>

          </section>
        )}

        <p>
          Emissione subordinata alla verifica
          indipendente dell'identità e alla
          decisione dell'operatore autorizzato.
        </p>

      </section>
    </main>
  );
}
