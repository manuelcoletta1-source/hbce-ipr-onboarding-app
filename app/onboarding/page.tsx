import CoreQualification from "./CoreQualification";
import Link from "next/link";

import { ROUTES } from "@/lib/constants";

const STEPS = [
  {
    number: "01",
    title: "UNEBDO · Registrazione",
    description:
      "Nome, cognome, email e telefono. Verifica OTP ed emissione CERT-01."
  },
  {
    number: "02",
    title: "OPC · Identità fiscale",
    description:
      "Inserimento CERT-01, codice fiscale e tessera sanitaria fronte e retro. Emissione CERT-02."
  },
  {
    number: "03",
    title: "NEUROLOOP · Identificazione",
    description:
      "Inserimento CERT-02 e documento CIE fronte e retro. Emissione CERT-03."
  },
  {
    number: "04",
    title: "METAEXCHANGE · Evidenza fotografica",
    description:
      "Inserimento CERT-03 e tre fotografie: frontale, sinistra e destra. Nessun video. Emissione CERT-04."
  },
  {
    number: "05",
    title: "CYBERGLOBAL · Autorità",
    description:
      "Inserimento CERT-04, accettazione delle policy e verifica umana. Emissione IPR Card e CERT-05."
  },
  {
    number: "06",
    title: "IOSPACE · JOKER-C2",
    description:
      "Inserimento CERT-05, emissione CERT-06 e trasferimento governato verso JOKER-C2."
  }
] as const;

export default function OnboardingPage() {
  return (
    <div className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">
          HERMETICUM B.C.E.
        </p>

        <h1 className="hbce-title">
          IPR PERSONAL V4 · MATRIX-SIX
        </h1>

        <p className="hbce-lead">
          Un unico percorso di registrazione,
          identificazione e autorita operativa
          per accedere a JOKER-C2.
        </p>

        <div className="hbce-actions">
          <Link
            className="hbce-btn hbce-btn--primary"
            href={ROUTES.onboardingStart}
          >
            Inizia Gate 01
          </Link>

          <Link
            className="hbce-btn hbce-btn--ghost"
            href="/onboarding/recovery-request"
          >
            Riprendi registrazione
          </Link>
        </div>
      </section>

      <CoreQualification />

      <section className="hbce-section">
        <div className="hbce-grid hbce-grid--2">
          {STEPS.map((step) => (
            <article
              className="hbce-card"
              key={step.number}
            >
              <p className="hbce-kicker">
                {step.number}
              </p>

              <h2>{step.title}</h2>

              <p>{step.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="hbce-section">
        <div className="hbce-card hbce-card--soft">
          <p className="hbce-kicker">
            MATRIX-SIX
          </p>

          <h2>
            Identita. Autorita. Esecuzione.
          </h2>

          <p>
            L'IPR costituisce un riferimento
            operativo interno HBCE e non
            sostituisce le identita ufficiali
            emesse dalle autorita pubbliche.
          </p>

          <p>
            Il nuovo percorso e in fase di
            qualificazione tecnica.
            L'accesso a JOKER-C2 richiede
            identita verificata, autorita valida
            e certificato operativo.
          </p>

          <p>
            VERSIONE CANDIDATA · HOLD. Nessuna autorizzazione al runtime
            viene concessa da questa pagina.
          </p>
        </div>
      </section>
    </div>
  );
}
