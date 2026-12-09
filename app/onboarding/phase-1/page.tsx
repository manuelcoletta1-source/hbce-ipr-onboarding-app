import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  ONBOARDING_SESSION_COOKIE_NAME,
  isValidOnboardingSessionCookieToken
} from "@/lib/server/onboarding-session-cookie";

import Phase1Client from "./Phase1Client";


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

          <Link
            className="hbce-btn"
            href="/onboarding/v4"
          >
            Consulta stato IPR V4 candidato
          </Link>

        </section>
      </div>

      <Phase1Client />
    </>
  );
}
