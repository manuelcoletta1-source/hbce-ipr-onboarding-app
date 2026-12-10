import Link from "next/link";

const gates = [
  ["01", "UNEBDO", "Registrazione e recapiti"],
  ["02", "OPC", "Identità fiscale"],
  ["03", "NEUROLOOP", "Identità civile"],
  ["04", "METAEXCHANGE", "Riscontro documentale"],
  ["05", "CYBERGLOBAL", "Contratto e autorità"],
  ["06", "IOSPACE", "Accesso JOKER-C2"]
] as const;

export default function HomePage() {
  return (
    <main className="hbce-container"
      style={{
        background: "#04080E",
        color: "#D5FAFF",
        minHeight: "80vh"
      }}>

      <section className="hbce-hero">
        <p style={{color:"#00E5FF"}}>
          HERMETICUM B.C.E. / MATRIX-SIX
        </p>

        <h1 className="hbce-title"
          style={{color:"#00E5FF"}}>
          IPR PERSONAL V4
        </h1>

        <p className="hbce-lead">
          Identità operativa.
          Continuità verificabile.
          Accesso governato.
        </p>

        <p>
          Il nuovo percorso candidato prevede
          sei gate, senza registrazione video
          e senza caricamento dei certificati
          intermedi.
        </p>

        <div className="hbce-actions">
          <Link
            className="hbce-btn hbce-btn--primary"
            href="/onboarding/start?profile=v4">
            AVVIA IPR
          </Link>

          <Link className="hbce-btn"
            href="/onboarding/v4">
            RIPRENDI SESSIONE
          </Link>

          <Link className="hbce-btn"
            href="/access/joker-c2">
            JOKER-C2 PERSONAL
          </Link>
        </div>
      </section>

      <section className="hbce-section">
        <h2>MATRIX-SIX · Sei gate</h2>

        <div className="hbce-grid hbce-grid--3">
          {gates.map(([id, framework, title]) => (
            <article key={id}
              className="hbce-card"
              style={{
                background:"#101D27",
                border:"1px solid #16454C"
              }}>

              <p style={{color:"#00E5FF"}}>
                {id} / {framework}
              </p>

              <h3>{title}</h3>
            </article>
          ))}
        </div>

        <p className="hbce-small">
          Percorso previsto, non attestazione
          di verifiche completate.
        </p>
      </section>

      <section className="hbce-section">
        <div className="hbce-card">
          <h2 style={{color:"#FFD600"}}>
            VERSIONE CANDIDATA · HOLD
          </h2>

          <p>
            La verifica dei recapiti non equivale
            alla verifica dell'identità civile.
            Certificazione e accesso operativo
            non sono ancora autorizzati.
          </p>

          <p>
            IPR è un riferimento operativo interno
            e non sostituisce le identità statali.
          </p>

          <p>
            <Link href="/privacy">Privacy</Link>
            {" · "}
            <Link href="/legal">Condizioni</Link>
          </p>
        </div>
      </section>

      <p style={{color:"#00E5FF"}}>
        BLINDATA · COMPUTABILE · EVOLUTIVA
      </p>
    </main>
  );
}
