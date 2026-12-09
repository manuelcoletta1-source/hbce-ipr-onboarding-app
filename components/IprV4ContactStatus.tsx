"use client";

import { useRef, useState } from "react";

import {
  isIprV4IntakeAvailable
} from "@/lib/ipr-v4-contact-intake";
import IprV4ContactIntake from "@/components/IprV4ContactIntake";

import {
  classifyIprV4ContactView,
  type IprV4ContactView
} from "@/lib/ipr-v4-contact-view";

import {
  getIprV4Workflow,
  matchesIprV4Workflow
} from "@/lib/ipr-v4-workflow";

const TITLES = {
  1: "Verifica dei recapiti",
  2: "Identità fiscale",
  3: "Identità civile",
  4: "Evidenze aggiuntive",
  5: "Contratto HBCE",
  6: "Accesso JOKER-C2"
} as const;

const REASONS: Record<string, string> = {
  CERTIFICATE_PENDING:
    "Recapiti confermati. Certificato da emettere.",

  CONTACT_NOT_ESTABLISHED:
    "Verifica dei recapiti non confermata.",

  FISCAL_SOURCE_NOT_CONFIGURED:
    "Fonte fiscale autorizzata non configurata.",

  CIVIL_SOURCE_NOT_CONFIGURED:
    "Identificazione istituzionale non attiva.",

  PHOTO_POLICY_PENDING:
    "Raccolta sospesa in attesa di approvazione.",

  PREREQUISITES_PENDING:
    "Requisiti precedenti da completare.",

  ACCESS_NOT_AUTHORIZED:
    "Accesso non autorizzato."
};

const MESSAGES: Record<IprV4ContactView, string> = {
  CONFIRMED:
    "Stato dei recapiti confermato dal server.",

  NOT_CONFIRMED:
    "Recapiti non ancora confermati.",

  SESSION_REQUIRED:
    "Sessione non disponibile. Torna alla procedura di avvio.",

  UNAVAILABLE:
    "Controllo non disponibile. Nessuna autorizzazione concessa."
};

export default function IprV4ContactStatus() {
  const [pending, setPending] =
    useState(false);

  const [result, setResult] =
    useState<IprV4ContactView | null>(null);

  const checking = useRef(false);

  const [intakeAvailable, setIntakeAvailable] =
    useState(false);

  async function checkStatus() {
    if (checking.current) return;

    checking.current = true;
    setPending(true);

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

      const status = classifyIprV4ContactView(
        response.status,
        payload
      );

      if (status === "CONFIRMED") {
        if (
          typeof payload !== "object" ||
          payload === null ||
          !("workflow" in payload) ||
          !matchesIprV4Workflow(
            payload.workflow,
            true
          )
        ) {
          setIntakeAvailable(false);
          setResult("UNAVAILABLE");
          return;
        }
      }

      if (status === "NOT_CONFIRMED") {
        const readiness = await fetch(
          "/api/onboarding/v4/intake-status",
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

        const readinessPayload: unknown =
          await readiness.json();

        const available =
          isIprV4IntakeAvailable(
            readiness.status,
            readinessPayload
          );

        setIntakeAvailable(available);
      } else {
        setIntakeAvailable(false);
      }

      setResult(status);

    } catch {
      setIntakeAvailable(false);
      setResult("UNAVAILABLE");

    } finally {
      checking.current = false;
      setPending(false);
    }
  }

  const workflow = getIprV4Workflow(
    !pending && result === "CONFIRMED"
  );

  return (
    <section className="hbce-section">
      <div className="hbce-card">
        <p className="hbce-kicker">
          MATRIX-SIX · Stato delle verifiche
        </p>

        <button
          type="button"
          className="hbce-btn hbce-btn--primary"
          disabled={pending}
          onClick={checkStatus}
        >
          {pending
            ? "Controllo in corso..."
            : "Controlla stato IPR"}
        </button>

        <p
          className="hbce-small"
          role="status"
          aria-live="polite"
        >
          {pending
            ? "Verifica della sessione corrente."
            : result
              ? MESSAGES[result]
              : "Stato non ancora consultato."}
        </p>

        <div className="hbce-divider" />

        {intakeAvailable ? (
          <IprV4ContactIntake
            disabled={pending}
          />
        ) : null}

        {!pending &&
          result === "NOT_CONFIRMED" &&
          !intakeAvailable ? (
            <p className="hbce-small" role="status">
              Registrazione non disponibile
              per la sessione corrente.
              Nessun dato aggiuntivo richiesto.
            </p>
          ) : null}

        {workflow.gates.map(gate => (
          <div
            className="hbce-card hbce-card--soft"
            key={gate.gate}
            style={{ marginBottom: "12px" }}
          >
            <p className="hbce-kicker">
              {String(gate.gate).padStart(2, "0")}
              {" · "}
              {gate.framework}
            </p>

            <h2>{TITLES[gate.gate]}</h2>

            <p className="hbce-small">
              {REASONS[gate.reason] ??
                "Verifica non disponibile."}
            </p>

            <p className="hbce-small">
              CERT-{String(gate.gate).padStart(2, "0")}
              {" · "}
              Non emesso
            </p>
          </div>
        ))}

        <p className="hbce-small">
          Profilo V4 candidato. Questa schermata
          non raccoglie documenti, non emette
          certificati e non autorizza accessi.
        </p>
      </div>
    </section>
  );
}
