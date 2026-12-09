import Link from "next/link";

import {
  PRIVACY_BOUNDARY_TEXT
} from "@/lib/constants";

import {
  OnboardingStartClient
} from "@/components/OnboardingStartClient";

export default function OnboardingStartPage() {
  return (
    <div className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">
          HBCE · IPR Identity
        </p>

        <h1 className="hbce-title">
          Crea la tua identità operativa.
        </h1>

        <p className="hbce-lead">
          Avvia la registrazione e verifica
          i tuoi recapiti.
        </p>
      </section>

      <section className="hbce-section">
        <div className="hbce-card">
          <h2>01 · Avvio registrazione</h2>

          <p>
            In questo passaggio il server
            crea una sessione protetta.
            Non vengono ancora richiesti
            documenti o fotografie.
          </p>

          <p>
            Consulta le{" "}
            <Link href="/legal">
              condizioni del servizio
            </Link>
            {" "}e le{" "}
            <Link href="/privacy">
              informazioni sulla privacy
            </Link>.
          </p>

          <OnboardingStartClient />

          <div className="hbce-divider" />

          <p className="hbce-small">
            La registrazione non verifica
            la tua identità civile, non emette
            una Carta IPR e non autorizza
            l'accesso a JOKER-C2.
          </p>

          <details>
            <summary>
              Informazioni tecniche sulla custodia
            </summary>
            <p>{PRIVACY_BOUNDARY_TEXT}</p>
          </details>
        </div>
      </section>
    </div>
  );
}
