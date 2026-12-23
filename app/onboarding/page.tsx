"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import IprCertificateUploader from "@/components/IprCertificateUploader";

import { getContinuationRouteFromCertificate } from "@/lib/ipr-phase-map";

import { ROUTES } from "@/lib/constants";

import type { AcceptedIprCertificateUpload } from "@/components/IprCertificateUploader";

import { OnboardingStepper } from "@/components/OnboardingStepper";

function getSafeNextPhase(upload: AcceptedIprCertificateUpload): string {
  return upload.certificate.next.next_phase ?? "NO_NEXT_PHASE";
}

function getSafePreviousPayloadSha256(
  upload: AcceptedIprCertificateUpload
): string {
  return upload.previousPayloadSha256 ?? "ROOT_CERTIFICATE";
}

export default function OnboardingPage() {
  const router = useRouter();

  const [acceptedUpload, setAcceptedUpload] =
    useState<AcceptedIprCertificateUpload | null>(null);

  const continuationRoute = useMemo(() => {
    if (!acceptedUpload) {
      return null;
    }

    return getContinuationRouteFromCertificate(acceptedUpload.certificate);
  }, [acceptedUpload]);

  function continueFromCertificate(): void {
    if (!continuationRoute) {
      return;
    }

    router.push(continuationRoute);
  }

  return (
    <div className="hbce-container">
      <section className="hbce-hero">
        <p className="hbce-kicker">HBCE IPR Onboarding App</p>

        <h1 className="hbce-title">Crea o riprendi il tuo IPR</h1>
        <p className="hbce-lead">La registrazione è indipendente dall’AI. Se hai già una sessione attiva, puoi riprenderla senza crearne un’altra.</p>
        <Link href={ROUTES.onboardingStart} className="hbce-btn hbce-btn--primary">Avvia o riprendi</Link>
      </section>
      <section className="hbce-card"><OnboardingStepper /></section>
      <details className="hbce-section" id="continue-ipr">
        <summary>Pratiche precedenti · Continua con un file HBCE-IPR</summary>
        <p>Solo per il formato precedente. Il caricamento non sostituisce le attestazioni V4.1. Non inserire dati personali durante lo sviluppo.</p>
        <IprCertificateUploader
          mode="read_any"
          required={false}
          title="Continua con un certificato HBCE-IPR esistente"
          description="Carica il certificato `.hbce.json` più recente. Il sistema legge lo stato della catena e apre la fase successiva prevista."
          onCertificateAccepted={(upload) => {
            setAcceptedUpload(upload);
          }}
          onValidation={(validation) => {
            if (!validation.valid) {
              setAcceptedUpload(null);
            }
          }}
        />

        {acceptedUpload ? (
          <div className="hbce-card hbce-card--success">
            <p className="hbce-kicker">Pronto per continuare</p>

            <h2>File del percorso precedente riconosciuto.</h2>

            <p>
              Il certificato HBCE-IPR caricato è valido. Procedi alla fase successiva. Se non è disponibile un percorso, la catena potrebbe essere terminata oppure richiedere un aggiornamento della mappa.
            </p>

            <div className="hbce-card-preview__meta">
              <div className="hbce-meta">
                <span className="hbce-meta__label">current_phase</span>
                <span className="hbce-meta__value hbce-mono">
                  {acceptedUpload.certificate.phase.code}
                </span>
              </div>

              <div className="hbce-meta">
                <span className="hbce-meta__label">next_phase</span>
                <span className="hbce-meta__value hbce-mono">
                  {getSafeNextPhase(acceptedUpload)}
                </span>
              </div>

              <div className="hbce-meta">
                <span className="hbce-meta__label">payload_sha256</span>
                <span className="hbce-meta__value hbce-mono">
                  {acceptedUpload.payloadSha256}
                </span>
              </div>

              <div className="hbce-meta">
                <span className="hbce-meta__label">
                  previous_payload_sha256
                </span>
                <span className="hbce-meta__value hbce-mono">
                  {getSafePreviousPayloadSha256(acceptedUpload)}
                </span>
              </div>

              <div className="hbce-meta">
                <span className="hbce-meta__label">continuation_route</span>
                <span className="hbce-meta__value hbce-mono">
                  {continuationRoute ?? "NO_ROUTE_AVAILABLE"}
                </span>
              </div>
            </div>

            <div className="hbce-actions">
              <button
                className="hbce-btn hbce-btn--primary"
                disabled={!continuationRoute}
                type="button"
                onClick={continueFromCertificate}
              >
                Continua alla fase successiva
              </button>
            </div>
          </div>
        ) : null}
      </details>
    </div>
  );
}
