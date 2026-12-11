import CoreQualification from "../../onboarding/CoreQualification";
import Link from "next/link";

export default function JokerC2AccessPage() {
  return (
    <main style={{
      background: "#04080E",
      color: "#D5FAFF",
      minHeight: "80vh",
      padding: "32px 20px"
    }}>
      <section style={{
        maxWidth: 760,
        margin: "0 auto",
        border: "1px solid #00E5FF",
        borderRadius: 16,
        padding: 28,
        background: "#101D27"
      }}>
        <p style={{ color: "#00E5FF" }}>
          HERMETICUM B.C.E. / MATRIX-SIX
        </p>

        <h1 style={{
          color: "#00E5FF",
          fontSize: "2.4rem"
        }}>
          JOKER-C2 PERSONAL
        </h1>

        <p>
          La tua controparte operativa digitale.
        </p>

        <h2 style={{ color: "#FFD600" }}>
          ACCESSO HOLD
        </h2>

        <p>
          Il nuovo percorso IPR V4 richiede
          sei gate governati.
          La registrazione video non fa parte
          del nuovo percorso previsto.
        </p>

        <p>
          Il precedente certificato 09 non
          autorizza automaticamente una sessione.
          La nuova verifica canonica non è
          ancora qualificata.
        </p>

        <Link
          href="/onboarding/start"
          style={{
            display: "inline-block",
            background: "#00E5FF",
            color: "#04080E",
            padding: "14px 20px",
            borderRadius: 8,
            fontWeight: 700,
            marginTop: 16
          }}
        >
          AVVIA IPR V4
        </Link>

        <p>
          <Link href="/onboarding/gate-06">
            Verifica Gate 06 con CERT-05
          </Link>
        </p>

        <CoreQualification />

        <section
          id="bcm-shadow"
          aria-label="Analisi conclusiva BCM"
          style={{
            border: "1px solid #A855F7",
            borderRadius: 12,
            padding: 20,
            marginTop: 24
          }}
        >
          <h2 style={{ color: "#A855F7" }}>
            AURORA · BCM SHADOW
          </h2>
          <p>Analisi conclusiva del processo IPR</p>
          <p>Modalità osservativa · Sola lettura</p>

          {[
            "UNEBDO",
            "OPC",
            "NEUROLOOP",
            "METAEXCHANGE",
            "CYBERGLOBAL",
            "IOSPACE"
          ].map(axis => (
            <p key={axis}>
              {axis} · <strong>N/D</strong>
            </p>
          ))}

          <p>Copertura: N/D</p>
          <p>P / F / U / N: N/D</p>
          <p>
            Inventario ed evidenze del processo
            non ancora qualificati.
          </p>
          <p>
            Nessun punteggio personale attribuito.
            Nessuna autorità di accesso o rilascio.
          </p>
        </section>


        <p style={{ marginTop: 32 }}>
          RELEASE NOT GRANTED
        </p>

        <p style={{ color: "#00E5FF" }}>
          BLINDATA · COMPUTABILE · EVOLUTIVA
        </p>
      </section>
    </main>
  );
}
