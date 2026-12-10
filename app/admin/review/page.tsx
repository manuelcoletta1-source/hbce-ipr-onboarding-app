import type { JSX } from "react";

export default function CredentialHoldPage(): JSX.Element {
  return (
    <main style={{
      minHeight: "70vh",
      maxWidth: "760px",
      margin: "0 auto",
      padding: "32px 16px",
      color: "#e5fcff"
    }}>
      <section
        aria-labelledby="credential-title"
        style={{
          background: "#060b10",
          border: "1px solid #16454c",
          borderRadius: "12px",
          padding: "24px"
        }}
      >
        <p style={{
          color: "#00f5ff",
          fontWeight: 700,
          letterSpacing: "0.12em"
        }}>
          HERMETICUM B.C.E. / MATRIX-SIX
        </p>

        <h1 id="credential-title">
          Approvazione amministrativa
        </h1>

        <p role="status" style={{
          color: "#ffd600",
          fontWeight: 700
        }}>
          SERVIZIO IN QUALIFICAZIONE
        </p>

        <p>
          La decisione amministrativa richiede un operatore autenticato, un mandato valido e una procedura qualificata.
        </p>

        <p>
          Nessuna credenziale viene emessa
          da questa pagina.
        </p>

        <p>
          I documenti storici non vengono
          cancellati o revocati da questa procedura.
        </p>

        <p>
          La registrazione dei recapiti non
          costituisce autorizzazione operativa.
        </p>

        <a
          href="/onboarding/start?profile=v4"
          style={{
            display: "inline-block",
            color: "#00f5ff",
            marginTop: "16px",
            padding: "12px",
            border: "1px solid #00f5ff",
            borderRadius: "8px",
            textDecoration: "none"
          }}
        >
          Percorso IPR V4
        </a>

        <p style={{
          color: "#8ba6b0",
          marginTop: "24px",
          fontSize: "12px"
        }}>
          HBCE-STRATEGY-2027-0001 /
          V1.2 R3 / CANDIDATE
        </p>
      </section>
    </main>
  );
}
