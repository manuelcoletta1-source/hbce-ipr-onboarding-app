import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  ONBOARDING_SESSION_COOKIE_NAME,
  isValidOnboardingSessionCookieToken
} from "@/lib/server/onboarding-session-cookie";

import IprV4ContactStatus
  from "@/components/IprV4ContactStatus";

export const dynamic = "force-dynamic";

export default async function IprV4Page() {
  const cookieStore = await cookies();

  const sessionCookie = cookieStore.get(
    ONBOARDING_SESSION_COOKIE_NAME
  );

  // Navigation guard only.
  // Actual session authority is checked by the API.

  if (!isValidOnboardingSessionCookieToken(
    sessionCookie?.value
  )) {
    redirect("/onboarding/start?profile=v4");
  }

  return (
    <div className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">
          HERMETICUM B.C.E. · IPR V4
        </p>

        <h1 className="hbce-title">
          Identità operativa europea
        </h1>

        <p className="hbce-lead">
          Sei verifiche progressive.
          Un'unica sessione di registrazione.
        </p>

        <p className="hbce-small">
          Profilo candidato non ancora attivo.
          Nessuna identità ufficiale europea
          viene emessa da questa schermata.
        </p>
      </section>

      <IprV4ContactStatus />

      <section className="hbce-section">
        <div className="hbce-card">
          <h2>Sessione corrente</h2>

          <p>
            Controlla lo stato IPR per iniziare
            la verifica minima dei recapiti.
            Se la sessione non è più disponibile,
            avviane una nuova.
          </p>

          <div className="hbce-actions">
            <Link
              className="hbce-btn"
              href="/onboarding/phase-1"
            >
              Torna alla registrazione
            </Link>

            <Link
              className="hbce-btn"
              href="/onboarding/start?profile=v4"
            >
              Avvio sessione
            </Link>
          </div>

          <p className="hbce-small">
            <Link href="/privacy">Privacy</Link>
            {" · "}
            <Link href="/legal">
              Condizioni del servizio
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}
