"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type ContactState =
  | "CHECKING"
  | "VERIFIED"
  | "DENIED"
  | "UNAVAILABLE";

export default function IdentificationPage() {
  const [state, setState] =
    useState<ContactState>("CHECKING");

  useEffect(() => {
    const controller = new AbortController();

    async function verifySession() {
      try {
        const response = await fetch(
          "/api/onboarding/contact-status",
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal
          }
        );

        const data = await response.json();

        if (controller.signal.aborted) return;

        if (
          response.status === 200 &&
          data.contact_verified === true &&
          data.identity_verified === false &&
          data.ipr_issuance_authorized === false &&
          data.joker_c2_access === "DENIED"
        ) {
          setState("VERIFIED");
          return;
        }

        setState(
          response.status === 401 ||
          response.status === 403
            ? "DENIED"
            : "UNAVAILABLE"
        );
      } catch {
        if (!controller.signal.aborted) {
          setState("UNAVAILABLE");
        }
      }
    }

    void verifySession();

    return () => controller.abort();
  }, []);

  return (
    <main className="hbce-container">
      <section className="hbce-card">
        <p className="hbce-kicker">
          HERMETICUM B.C.E. / IPR
        </p>

        <h1>Identificazione personale</h1>

        <p>Passaggio 2 di 4.</p>

        {state === "CHECKING" && (
          <p role="status">
            Verifica della sessione in corso.
          </p>
        )}

        {state === "DENIED" && (
          <>
            <p>Sessione di contatto non autorizzata.</p>
            <Link href="/onboarding/phase-1">
              Torna alla registrazione
            </Link>
          </>
        )}

        {state === "UNAVAILABLE" && (
          <p role="status">
            Verifica temporaneamente non disponibile.
            Ricaricare la pagina.
          </p>
        )}

        {state === "VERIFIED" && (
          <>
            <section className="hbce-card hbce-card--soft">
              <h2>Contatti verificati</h2>
              <p>
                La sessione di registrazione è confermata.
              </p>
            </section>

            <section className="hbce-card hbce-card--soft">
              <h2>Documento di identità</h2>
              <p>
                CIE o documento equivalente ammesso
                dalla futura policy di identificazione.
              </p>
              <p>
                Acquisizione documentale non ancora attiva.
              </p>
            </section>

            <section className="hbce-card hbce-card--soft">
              <h2>Responsabilità individuale</h2>
              <p>
                La dichiarazione di autenticità non
                sostituisce la verifica dell'identità.
              </p>
            </section>

            <p>
              Identificazione non completata.
              Emissione IPR non autorizzata.
            </p>
          </>
        )}
      </section>
    </main>
  );
}
