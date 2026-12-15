import Link from "next/link";

import {
  OnboardingStartClient
} from "@/components/OnboardingStartClient";

import {
  PRIVACY_BOUNDARY_TEXT
} from "@/lib/constants";

import {
  BoundaryNotice
} from "@/components/BoundaryNotice";

import {
  IPR_6GATE_CONTRACT,
  IPR_6GATE_DEFINITIONS
} from "@/lib/ipr-6gate-contract";

const TITLES = [
  "Registrazione e contatti",
  "Identità fiscale",
  "Identità civile",
  "Evidenze fotografiche",
  "Certificazione IPR",
  "Accesso governato JOKER-C2"
] as const;

const DETAILS = [
  "Nome, cognome, email e telefono.",
  "Documento fiscale fronte e retro.",
  "Documento ufficiale fronte e retro.",
  "Tre fotografie statiche. Nessun video.",
  "Identità verificata e autorizzazione umana.",
  "Certificato valido e trasferimento IOSPACE."
] as const;

export default function OnboardingStartPage() {
  return (
    <main className="hbce-container">

      <section className="hbce-hero">
        <p className="hbce-kicker">
          PLATFORM V3.3 · IPR PERSONAL V4
        </p>

        <h1 className="hbce-title">
          Entra in MATRIX-SIX
        </h1>

        <p className="hbce-lead">
          Crea la tua posizione IPR.
          Identità, autorità e continuità
          operativa individuale.
        </p>

        <p>
          {IPR_6GATE_CONTRACT.certificateCount}
          {" "}gate · Nessun video obbligatorio.
        </p>

        <p className="hbce-small">
          VERSIONE CANDIDATA · RELEASE HOLD
        </p>
      </section>

      <section className="hbce-section">
        <div className="hbce-grid hbce-grid--2">
          {IPR_6GATE_DEFINITIONS.map((gate) => (
            <article
              className="hbce-card"
              key={gate.gate}
            >
              <p className="hbce-kicker">
                GATE {String(gate.gate).padStart(2, "0")}
              </p>

              <h2>{TITLES[gate.gate - 1]}</h2>

              <p>{DETAILS[gate.gate - 1]}</p>

              <p className="hbce-small">
                {gate.issuedCertificate}
              </p>
            </article>
          ))}
        </div>
      </section>

      <section className="hbce-section">
        <article className="hbce-card">
          <h2>Inizia la registrazione IPR</h2>

          <p>
            La registrazione iniziale non
            costituisce verifica dell&apos;identità
            né autorizzazione al runtime.
          </p>

          <div className="hbce-actions">
            <Link href="/legal" className="hbce-btn">
              Condizioni operative
            </Link>
            <Link href="/privacy" className="hbce-btn">
              Informativa privacy
            </Link>
          </div>

          <OnboardingStartClient />

          <Link href="/onboarding/recovery-request">
            Recupera la tua posizione IPR
          </Link>
        </article>
      </section>

      <section className="hbce-section" aria-labelledby="hbce-product-status">
        <article className="hbce-card hbce-card--soft">
          <p className="hbce-kicker">HBCE · ENGINEERING STATUS</p>
          <h2 id="hbce-product-status">Integrazione del prodotto</h2>
          <p>Checkpoint documentale del 15 dicembre 2026. Non è una verifica
            in tempo reale, un certificato o un’autorizzazione.</p>
          <div className="hbce-grid hbce-grid--2">
            {[
              ["MATRIX-SIX", "Build candidata PASS"],
              ["SHA-256 · Ed25519", "Integrati nel candidato"],
              ["ML-DSA-65 · ML-KEM-768", "Test delle primitive PASS"],
              ["CCL · Crypto-agility", "Parziale"],
              ["Registrazione persistente", "PASS in Preview protetta"],
              ["Verifica contatti", "HOLD"],
              ["Sei gate IPR V4.1 + C07", "Da completare"],
              ["PQM · Memoria post-quantistica", "Da implementare"],
              ["BCM", "Da qualificare"],
              ["JOKER-C2 Personal", "HOLD"],
              ["Integrazione sul dominio ufficiale", "HOLD"]
            ].map(([label, status]) => (
              <div className="hbce-card" key={label}>
                <h3>{label}</h3>
                <p>{status}</p>
              </div>
            ))}
          </div>
          <p className="hbce-small">Baseline P6-O: 1.327 test, 103 suite,
            349 sorgenti verificati. Non costituisce una certificazione di produzione.</p>
          <div className="hbce-actions">
            <a className="hbce-btn" href="https://github.com/manuelcoletta1-source/hbce-ipr-onboarding-app">Sorgente applicazione IPR</a>
            <a className="hbce-btn" href="https://github.com/manuelcoletta1-source/hbce-ipr-onboarding-app/commit/ef76334d9a36250cf067ea66a433746d17e97fb9">Revisione verificata</a>
            <a className="hbce-btn" href="https://manuelcoletta1-source.github.io/hbce-ipr-onboarding-app/">Documentazione pubblica (legacy)</a>
          </div>
        </article>
      </section>

      <section className="hbce-section">
        <BoundaryNotice title="Protezione dei dati">
          {PRIVACY_BOUNDARY_TEXT}
        </BoundaryNotice>
      </section>

      <section className="hbce-section">
        <article className="hbce-card hbce-joker-personal">
          <h2>JOKER-C2 PERSONAL</h2>

          <p>
            La tua controparte cibernetica.
            Progresso individuale governato,
            subordinato alla tua autorità.
          </p>

          <p>MATRIX-SIX · CCL · PQC · BCM</p>

          <Link href="/access/joker-c2">
            Stato accesso JOKER-C2
          </Link>
        </article>
      </section>

    </main>
  );
}
