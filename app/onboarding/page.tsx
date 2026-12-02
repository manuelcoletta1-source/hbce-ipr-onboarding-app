import Link from "next/link";

import { ROUTES } from "@/lib/constants";

const STEPS = [
  {
    number: "01",
    title: "Registrazione",
    description:
      "Verifica il tuo indirizzo email e il tuo numero di telefono."
  },
  {
    number: "02",
    title: "Identificazione",
    description:
      "Verifica la tua identita elettronica attraverso una fonte attendibile."
  },
  {
    number: "03",
    title: "Riferimento territoriale e fiscale",
    description:
      "Associa i riferimenti nazionali necessari al tuo profilo IPR."
  },
  {
    number: "04",
    title: "Sottoscrizione",
    description:
      "Esamina le clausole e completa la procedura contrattuale."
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
          Identita operativa IPR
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
            Inizia registrazione
          </Link>
        </div>
      </section>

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
            Nessuna autorizzazione al runtime
            viene concessa da questa pagina.
          </p>
        </div>
      </section>
    </div>
  );
}
