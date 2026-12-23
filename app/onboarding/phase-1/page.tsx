import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  ONBOARDING_SESSION_COOKIE_NAME
} from "@/lib/server/onboarding-session-cookie";

import { inspectRegistration } from "@/lib/server/inspect-registration";
import Phase1Client from "./Phase1Client";

export default async function Phase1Page() {

  const cookieStore = await cookies();

  const sessionCookie = cookieStore.get(
    ONBOARDING_SESSION_COOKIE_NAME
  );

  const state = await inspectRegistration(sessionCookie?.value);
  if (state === "HOLD") {
    return <div className="hbce-container"><section className="hbce-card" role="alert">
      <h1>Sessione da verificare</h1>
      <p>La verifica non è disponibile. Il modulo dei contatti rimane sospeso.</p>
      <a className="hbce-btn" href="/onboarding/phase-1">Riprova</a>
    </section></div>;
  }
  if (state !== "RESUME") redirect("/onboarding/start");

  return (
    <>
      <div className="hbce-container">
        <section className="hbce-card">

          <p className="hbce-kicker">
            HBCE IPR · Sessione onboarding
          </p>

          <p>
            Sessione confermata. La verifica dei contatti è distinta dal rilascio del C07.
          </p>

          <Link
            className="hbce-btn"
            href="/onboarding/start"
          >
            Torna al riepilogo
          </Link>

        </section>
      </div>

      <Phase1Client />
    </>
  );
}
