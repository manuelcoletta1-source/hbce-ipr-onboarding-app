import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  ONBOARDING_SESSION_COOKIE_NAME,
  isValidOnboardingSessionCookieToken
} from "@/lib/server/onboarding-session-cookie";

import Phase1Client from "./Phase1Client";
import {
  readPreviewStartedRegistration
} from "@/lib/server/hbce-started-registration";
import { evaluateUatEnvironment, effectiveUatMode } from "@/lib/client-uat-boundary";

export default async function Phase1Page() {

  const cookieStore = await cookies();

  const sessionCookie = cookieStore.get(
    ONBOARDING_SESSION_COOKIE_NAME
  );

  if (
    !isValidOnboardingSessionCookieToken(
      sessionCookie?.value
    )
  ) {
    redirect("/onboarding/start");
  }

  const uat = evaluateUatEnvironment(process.env);
  if (uat.kind === "preview" && effectiveUatMode(process.env) === "contacts-only") {
    return <Phase1Client contactsOnly />;
  }
  if (uat.kind === "preview" || uat.kind === "production-registration") {
    const confirmed=uat.kind === "preview" &&
      await readPreviewStartedRegistration(sessionCookie?.value);
    return (
      <main className="hbce-container">
        <section className="hbce-card">
          <h1>Sessione di registrazione</h1>
          <p role="status">{confirmed
            ? "Registrazione persistente confermata. Sessione attiva e ricevuta V2 verificata."
            : "Registrazione non confermata: sessione, ricevuta o servizio non disponibile."
          }</p>
          <p>La registrazione non costituisce verifica dell’identità o emissione IPR.</p>
          <p>Collaudo candidato: la verifica OTP e l’emissione IPR non sono ancora abilitate. Non inserire dati personali.</p>
          <Link href="/onboarding/start">Torna alla registrazione</Link>
        </section>
      </main>
    );
  }
  if (uat.kind === "denied") redirect("/onboarding/start");
  return (
    <>
      <div className="hbce-container">
        <section className="hbce-card">

          <p className="hbce-kicker">
            HBCE IPR · Sessione onboarding
          </p>

          <p>
            Se non ricevi i codici di verifica
            oppure la sessione risulta scaduta,
            torna alla procedura di avvio.
          </p>

          <Link
            className="hbce-btn"
            href="/onboarding/start"
          >
            Avvio sessione IPR
          </Link>

        </section>
      </div>

      <Phase1Client />
    </>
  );
}
