"use client";

import { useState } from "react";

type Issued = {
  certificate: Record<string, unknown>;
  handoff: Record<string, unknown>;
  human_ipr: string;
};

export default function Gate06Page() {
  const [file, setFile] =
    useState<File | null>(null);

  const [issued, setIssued] =
    useState<Issued | null>(null);

  const [busy, setBusy] =
    useState(false);

  const [status, setStatus] =
    useState("");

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
    if (!file || busy) return;

    setBusy(true);
    setIssued(null);
    setStatus("");

    try {
      if (file.size < 1 || file.size > 32768) {
        setStatus("CERT-05 non valido.");
        return;
      }

      const certificate =
        JSON.parse(await file.text());

      const response = await fetch(
        "/api/onboarding/gate-06",
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            certificate
          })
        }
      );

      const result = await response.json();

      if (
        response.status === 201 &&
        result.status === "IOSPACE_HANDOFF_ISSUED" &&
        result.certificate06_issued === true &&
        result.certificate?.payload?.gate === 6 &&
        result.handoff?.payload?.protocol ===
          "HBCE-IPR-IOSPACE-v1" &&
        typeof result.human_ipr === "string"
      ) {
        setIssued(result);

        setStatus(
          "CERT-06 emesso. Trasferimento IOSPACE disponibile."
        );

        return;
      }

      setStatus(
        result.status ?? "Emissione non confermata."
      );

    } catch {
      setStatus("Operazione non confermata.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="hbce-container">

      <section className="hbce-hero">

        <p className="hbce-kicker">
          MATRIX-SIX · IOSPACE · GATE 06 DI 06
        </p>

        <h1 className="hbce-title">
          Accesso governato JOKER-C2
        </h1>

        <p className="hbce-lead">
          Verifica CERT-05 e inizializzazione
          del trasferimento IOSPACE.
        </p>

      </section>

      <section className="hbce-card">

        <label className="hbce-field">
          <span>Certificato 05 obbligatorio</span>
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={event => {
              setFile(event.target.files?.[0] ?? null);
              setIssued(null);
            }}
          />
        </label>

        <button
          type="button"
          className="hbce-btn hbce-btn--primary"
          disabled={!file || busy || issued !== null}
          onClick={submit}
        >
          {busy
            ? "Verifica IOSPACE..."
            : "Emetti CERT-06"}
        </button>

        {status && <p role="status">{status}</p>}

        {issued && (
          <section className="hbce-card">

            <h2>Continuità IPR</h2>

            <strong>{issued.human_ipr}</strong>

            <p>
              UNEBDO · OPC · NEUROLOOP ·
              METAEXCHANGE · CYBERGLOBAL · IOSPACE
            </p>

            <button
              type="button"
              className="hbce-btn hbce-btn--primary"
              onClick={() => download(
                "HBCE-IPR-CERT-06.json",
                issued.certificate
              )}
            >
              Scarica CERT-06
            </button>

            <button
              type="button"
              className="hbce-btn"
              onClick={() => download(
                "HBCE-IOSPACE-HANDOFF.json",
                issued.handoff
              )}
            >
              Scarica trasferimento IOSPACE
            </button>

            <p>
              Trasferimento valido per cinque minuti.
              Custodire il file in modo riservato.
            </p>

            <p>
              Accesso runtime subordinato alla verifica
              dell'autorità sul server JOKER-C2.
            </p>

          </section>
        )}

      </section>

    </main>
  );
}
