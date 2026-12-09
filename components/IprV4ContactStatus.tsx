"use client";

import { useState } from "react";

import {
  classifyIprV4ContactView,
  type IprV4ContactView
} from "@/lib/ipr-v4-contact-view";

const MESSAGES: Record<IprV4ContactView, string> = {
  CONFIRMED:
    "Recapiti confermati dal server. Identità civile e accesso non ancora verificati.",
  NOT_CONFIRMED:
    "Verifica dei recapiti non ancora confermata.",
  SESSION_REQUIRED:
    "Sessione non disponibile. Torna alla procedura di avvio.",
  UNAVAILABLE:
    "Verifica temporaneamente non disponibile. Nessuna autorizzazione concessa."
};

export default function IprV4ContactStatus() {
  const [pending, setPending] = useState(false);

  const [result, setResult] =
    useState<IprV4ContactView | null>(null);

  async function checkStatus() {
    setPending(true);
    setResult(null);

    try {
      const response = await fetch(
        "/api/onboarding/v4/contact-status",
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            Accept: "application/json"
          },
          signal: AbortSignal.timeout(10000)
        }
      );

      const payload: unknown =
        await response.json();

      setResult(
        classifyIprV4ContactView(
          response.status,
          payload
        )
      );
    } catch {
      setResult("UNAVAILABLE");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <div className="hbce-divider" />

      <p className="hbce-kicker">
        UNEBDO · Verifica server
      </p>

      <button
        type="button"
        className="hbce-btn"
        disabled={pending}
        onClick={checkStatus}
      >
        {pending
          ? "Controllo in corso..."
          : "Controlla verifica recapiti"}
      </button>

      <p
        className="hbce-small"
        role="status"
        aria-live="polite"
      >
        {pending
          ? "Interrogazione della sessione corrente."
          : result
            ? MESSAGES[result]
            : "Nessun controllo richiesto in questa pagina."}
      </p>

      {result === "CONFIRMED" ? (
        <div className="hbce-card hbce-card--soft">
          <p className="hbce-kicker">
            Prossime verifiche IPR V4
          </p>

          <h3>02 · Identità fiscale</h3>

          <p className="hbce-small">
            Il codice fiscale sarà richiesto
            soltanto quando necessario.
            Il servizio di riscontro
            istituzionale non è ancora attivo.
          </p>

          <div className="hbce-divider" />

          <h3>03 · Identità civile</h3>

          <p className="hbce-small">
            Identificazione tramite una fonte
            istituzionale autorizzata.
            Integrazione non ancora attiva.
          </p>

          <p className="hbce-small">
            Nessun documento aggiuntivo
            richiesto in questa consultazione.
            Nessun certificato V4 emesso.
          </p>
        </div>
      ) : null}

      <p className="hbce-small">
        Consultazione dello stato V4 candidato.
        Non emette certificati e non abilita
        ulteriori operazioni.
      </p>
    </div>
  );
}
