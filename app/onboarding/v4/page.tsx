import IprV4CanonicalStatus from "@/components/IprV4CanonicalStatus";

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

      <>
        <>
          <IprV4ContactStatus />
          <IprV4CanonicalStatus />
        </>

        {/* HBCE_IPR_CUSTOMER_R3_022_R2 */}

        <section
          aria-labelledby="hbce-ipr-r3"
          style={{
            marginTop: "24px",
            padding: "20px",
            background: "#060b10",
            border: "1px solid #16454c",
            borderRadius: "12px",
            color: "#e5fcff"
          }}
        >
          <p style={{
            color: "#00f5ff",
            letterSpacing: "0.12em",
            fontSize: "12px",
            fontWeight: 700
          }}>
            HERMETICUM B.C.E. / MATRIX-SIX
          </p>

          <h2 id="hbce-ipr-r3">
            Identità e continuità operativa
          </h2>

          <p>
            IPR costituisce il riferimento
            identificativo del soggetto.
            La sua verifica è distinta
            dai servizi commerciali.
          </p>

          <details style={{
            padding: "16px",
            border: "1px solid #16454c",
            borderRadius: "8px",
            marginTop: "16px"
          }}>
            <summary style={{
              color: "#00f5ff",
              cursor: "pointer",
              fontWeight: 600
            }}>
              Percorso di verifica IPR V4
            </summary>

            <ol style={{
              display: "grid",
              gap: "12px",
              paddingLeft: "24px"
            }}>
              <li>Registrazione e recapiti</li>
              <li>Identità fiscale</li>
              <li>Identità civile</li>
              <li>Riscontro documentale</li>
              <li>Contratto e autorità</li>
              <li>Verifica per accesso JOKER-C2</li>
            </ol>

            <p>
              Guida descrittiva.
              Non rappresenta verifiche completate
              o credenziali emesse.
            </p>
          </details>

          <div style={{
            display: "grid",
            gridTemplateColumns:
              "repeat(auto-fit, minmax(min(100%, 200px), 1fr))",
            gap: "12px",
            marginTop: "20px"
          }}>

            <article style={{
              border: "1px solid #16454c",
              borderRadius: "8px",
              padding: "16px"
            }}>
              <h3 style={{color: "#00f5ff"}}>
                JOKER-C2
              </h3>

              <p>Personal Runtime</p>

              <p>
                Identità operativa personale portabile,
                subordinata alle verifiche e alle
                autorizzazioni richieste.
              </p>

              <small style={{color: "#ffd600"}}>
                INTEGRAZIONE CANDIDATA
              </small>
            </article>

            <article style={{
              border: "1px solid #16454c",
              borderRadius: "8px",
              padding: "16px"
            }}>
              <h3 style={{color: "#00f5ff"}}>
                Services Console
              </h3>

              <p>Servizi e contratti</p>

              <p>
                Preventivi in EUR, fatturazione
                e pagamenti fiat o crypto tramite
                provider da qualificare.
              </p>

              <small style={{color: "#ffd600"}}>
                PAYMENT LAYER NON ATTIVO
              </small>
            </article>
          </div>

          <aside style={{
            background: "#101108",
            border: "1px solid #725f18",
            borderRadius: "8px",
            padding: "16px",
            marginTop: "20px"
          }}>
            <strong style={{color: "#ffd600"}}>
              Sicurezza e autorità
            </strong>

            <p>
              Un pagamento non conferisce
              automaticamente accesso a JOKER-C2.
            </p>

            <p>
              La conferma dei recapiti non equivale
              a identità verificata, certificazione
              o autorizzazione operativa.
            </p>

            <p>
              Questa pagina non abilita pagamenti,
              emissione di credenziali o accesso
              produttivo.
            </p>
          </aside>

          <p style={{
            fontSize: "11px",
            color: "#8ba6b0",
            marginTop: "20px"
          }}>
            HBCE-STRATEGY-2027-0001 /
            V1.2 R3 / IPR V4 CANDIDATE
          </p>
        </section>
      </>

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
