import {
  PRIVACY_BOUNDARY_TEXT
} from "@/lib/constants";

import {
  BoundaryNotice
} from "@/components/BoundaryNotice";

import {
  OnboardingStartClient
} from "@/components/OnboardingStartClient";

import {
  OnboardingStepper
} from "@/components/OnboardingStepper";

import {
  StatusBadge
} from "@/components/StatusBadge";

const INITIAL_STATE_ITEMS = [
  {
    label:
      "Registrazione",
    status:
      "started"
  },
  {
    label:
      "Email",
    status:
      "pending"
  },
  {
    label:
      "IPR",
    status:
      "not_created"
  },
  {
    label:
      "Accesso a JOKER-C2",
    status:
      "denied"
  }
] as const;

const START_BOUNDARIES = [
  "C01 · Account, informativa e contatti verificati",
  "C02 · Profilo minimo e riferimenti necessari",
  "C03 · Identità verificata e provenienza della verifica",
  "C04 · Riscontro documentale secondo la policy applicabile",
  "C05 · Verifica della policy e dell’autorità competente",
  "C06 · Prova di controllo della credenziale personale"
] as const;

export default function OnboardingStartPage() {
  return (
    <div className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">
          MATRIX ACCESS · Ingresso senza AI
        </p>

        <h1 className="hbce-title">
          Crea IPR
        </h1>

        <p className="hbce-lead">
          Avvia una sessione personale. I sei controlli previsti per il certificato
          C07 sono descritti qui sotto. Non serve attivare JOKER-C2.
          L’emissione reale del C07 è sospesa. Non inviare documenti personali
          durante questa fase di sviluppo.
        </p>
      </section>

      <section className="hbce-section">
        <div className="hbce-grid hbce-grid--2">
          <div className="hbce-card">
            <p className="hbce-kicker">
              Avvio
            </p>

            <h2>
              Inizia la registrazione
            </h2>

            <p>
              Il server genera i riferimenti della sessione dopo aver ricevuto le accettazioni. Questo passaggio non certifica la tua identità.
            </p>

            <OnboardingStartClient />
          </div>

          <div className="hbce-card hbce-card--soft">
            <p className="hbce-kicker">
              Stato previsto dopo l’avvio
            </p>

            <h2>
              Sessione iniziale
            </h2>

            <p>
              Questo riepilogo descrive lo stato iniziale previsto. Non è una verifica in tempo reale.
            </p>

            <div className="hbce-card-preview__meta">
              {INITIAL_STATE_ITEMS.map(
                (item) => (
                  <div
                    className="hbce-meta"
                    key={item.label}
                  >
                    <span className="hbce-meta__label">
                      {item.label}
                    </span>

                    <span className="hbce-meta__value">
                      <StatusBadge
                        status={
                          item.status
                        }
                      />
                    </span>
                  </div>
                )
              )}
            </div>

            <div className="hbce-divider" />

            <h3>Controlli richiesti per C07 · specifica V4.1</h3>
            <ul className="hbce-list">
              {START_BOUNDARIES.map(
                (boundary) => (
                  <li key={boundary}>
                    {boundary}
                  </li>
                )
              )}
            </ul>

            <div className="hbce-divider" />

            <BoundaryNotice
              title="C07 · Emissione sospesa"
            >
              Le fasi precedenti non equivalgono alle sei attestazioni firmate. Anche dopo il rilascio, il certificato da solo non autorizzerà accessi o operazioni.
            </BoundaryNotice>
          </div>
        </div>
      </section>

      <section className="hbce-section">
        <div className="hbce-card">
          <h2>
            Percorso di registrazione attuale
          </h2>

          <OnboardingStepper
            currentStep="start"
          />
        </div>
      </section>

      <section className="hbce-section">
        <BoundaryNotice
          title="Riservatezza"
        >
          {PRIVACY_BOUNDARY_TEXT}
        </BoundaryNotice>
      </section>
    </div>
  );
}
