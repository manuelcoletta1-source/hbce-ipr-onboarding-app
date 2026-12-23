import { cookies } from "next/headers";
import Link from "next/link";
import { ONBOARDING_SESSION_COOKIE_NAME } from "@/lib/server/onboarding-session-cookie";
import { inspectRegistration } from "@/lib/server/inspect-registration";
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

const START_BOUNDARIES = [
  "C01 · Account, informativa e contatti verificati",
  "C02 · Profilo minimo e riferimenti necessari",
  "C03 · Identità verificata e provenienza della verifica",
  "C04 · Riscontro documentale secondo la policy applicabile",
  "C05 · Verifica della policy e dell’autorità competente",
  "C06 · Prova di controllo della credenziale personale"
] as const;

export default async function OnboardingStartPage() {
  const jar = await cookies();
  const state = await inspectRegistration(jar.get(ONBOARDING_SESSION_COOKIE_NAME)?.value);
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

            {state === "RESUME" ? (
              <>
                <h2>Riprendi la registrazione</h2>
                <p>La sessione è attiva. Puoi proseguire con i contatti.</p>
                <Link prefetch={false} className="hbce-btn hbce-btn--primary" href="/onboarding/phase-1">Continua</Link>
              </>
            ) : state === "HOLD" ? (
              <div role="alert">
                <h2>Verifica temporaneamente sospesa</h2>
                <p>Non possiamo confermare lo stato della sessione. Riprova senza avviare una seconda pratica.</p>
                <a className="hbce-btn" href="/onboarding/start">Ricontrolla</a>
              </div>
            ) : (
              <>
                <h2>Inizia la registrazione</h2>
                {state === "RESTART" && <p role="status">La sessione precedente non è più utilizzabile.</p>}
                <p>Per iniziare invii solo le due accettazioni. Il server crea una sessione personale.</p>
                <OnboardingStartClient />
              </>
            )}
          </div>

          <div className="hbce-card hbce-card--soft">
            <h2>Sei controlli previsti per il C07</h2>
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
