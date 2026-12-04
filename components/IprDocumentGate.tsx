"use client";

import { useState } from "react";
import Link from "next/link";

import {
  declarationFields,
  parseDocumentDeclaration
} from "@/lib/ipr-document-declaration";

export function IprDocumentGate({
  gate
}: {
  gate: 2 | 3;
}) {
  const [previous, setPrevious] =
    useState<File | null>(null);

  const [front, setFront] =
    useState<File | null>(null);

  const [back, setBack] =
    useState<File | null>(null);

  const [certificate, setCertificate] =
    useState<Record<string, unknown> | null>(null);

  const [busy, setBusy] = useState(false);
  const [declaration, setDeclaration] =
    useState<Record<string, string>>({});

  const fields = declarationFields(gate);

  const ready = fields.every(
    ([key]) => !!declaration[key]?.trim()
  );
  const [message, setMessage] = useState("");

  const title =
    gate === 2
      ? "Tessera sanitaria"
      : "Carta di identità elettronica";

  const endpoint =
    gate === 2
      ? "/api/onboarding/fiscal"
      : "/api/onboarding/documents";

  async function submit() {
    if (!previous || !front || !back ||
        busy || certificate) return;

    setBusy(true);
    setMessage("");

    try {
      if (
        previous.size > 32768 ||
        front.size > 2000000 ||
        back.size > 2000000
      ) {
        setMessage("Dimensione file non consentita.");
        return;
      }

      let validated: Record<string, string>;

      try {
        validated = parseDocumentDeclaration(
          gate, declaration
        );
      } catch {
        setMessage("Controlla tutti i dati dichiarati.");
        return;
      }

      const data = new FormData();

      data.append(
        "declaration",
        JSON.stringify(validated)
      );

      data.append("certificate", previous);
      data.append("front", front);
      data.append("back", back);

      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        body: data
      });

      const result = await response.json();

      if (
        response.status !== 201 ||
        result.status !== "CERTIFICATE_ISSUED" ||
        !result.certificate
      ) {
        setMessage(
          result.reason ??
          result.status ??
          "Acquisizione non confermata"
        );
        return;
      }

      setCertificate(result.certificate);
      setMessage(
        "Acquisizione registrata. Scarica il certificato prima di continuare."
      );

    } catch {
      setMessage(
        "Errore di comunicazione con il server."
      );
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!certificate) return;

    const url = URL.createObjectURL(
      new Blob(
        [JSON.stringify(certificate, null, 2)],
        { type: "application/json" }
      )
    );

    const link = document.createElement("a");
    link.href = url;
    link.download = `HBCE-IPR-CERT-0${gate}.json`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);


  }

  return (
    <main className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">
          IPR · GATE 0{gate} DI 06
        </p>

        <h1 className="hbce-title">{title}</h1>

        <p className="hbce-lead">
          Inserisci i dati manualmente. Carica il certificato precedente
          e il documento fronte e retro.
        </p>
      </section>

      <section className="hbce-section">
        <div className="hbce-card">

          <div className="hbce-field">
            <label>
              Certificato 0{gate - 1} obbligatorio
            </label>
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy || !!certificate}
              onChange={e =>
                setPrevious(e.target.files?.[0] ?? null)
              }
            />
          </div>

          <h2>Dati riportati sul documento</h2>

          {fields.map(([key, label, type]) => (
            <div className="hbce-field" key={key}>
              <label htmlFor={`document-${key}`}>
                {label}
              </label>
              <input
                id={`document-${key}`}
                type={type}
                required
                maxLength={150}
                autoComplete="off"
                disabled={busy || !!certificate}
                value={declaration[key] ?? ""}
                onChange={event => {
                  const value = event.target.value;

                  setDeclaration(old => ({
                    ...old,
                    [key]: value
                  }));
                }}
              />
            </div>
          ))}

          <div className="hbce-field">
            <label>{title} - fronte</label>
            <input
              type="file"
              accept="image/jpeg,image/png"
              disabled={busy || !!certificate}
              onChange={e =>
                setFront(e.target.files?.[0] ?? null)
              }
            />
          </div>

          <div className="hbce-field">
            <label>{title} - retro</label>
            <input
              type="file"
              accept="image/jpeg,image/png"
              disabled={busy || !!certificate}
              onChange={e =>
                setBack(e.target.files?.[0] ?? null)
              }
            />
          </div>

          {!certificate && (
            <button
              type="button"
              className="hbce-btn hbce-btn--primary"
              disabled={!ready || !previous || !front || !back || busy}
              onClick={submit}
            >
              {busy
                ? "Acquisizione in corso..."
                : `Acquisisci documento ed emetti CERT-0${gate}`}
            </button>
          )}

          {message && <p role="status">{message}</p>}

          {certificate && (
            <button
              type="button"
              className="hbce-btn hbce-btn--primary"
              onClick={download}
            >
              Scarica CERT-0{gate}
            </button>
          )}

          {certificate && gate === 2 && (
            <Link
              className="hbce-btn"
              href="/onboarding/documents"
            >
              Continua al Gate 03
            </Link>
          )}

          {certificate && gate === 3 && (
            <Link
              className="hbce-btn"
              href="/onboarding/photo-video"
            >
              Continua al Gate 04
            </Link>
          )}

          <p>
            L'acquisizione documentale non costituisce
            verifica definitiva dell'identità.
          </p>

        </div>
      </section>
    </main>
  );
}
