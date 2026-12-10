import {
  CORE_SHADOW_QUALIFICATION as core
} from "../../lib/core-shadow-qualification";

export default function CoreQualification() {
  return (
    <section
      aria-label="Qualificazione Core HBCE"
      style={{
        background: "#101D27",
        border: "1px solid #00E5FF",
        borderRadius: 12,
        padding: 20,
        margin: "24px 0",
        color: "#D5FAFF"
      }}
    >
      <p style={{color: "#00E5FF"}}>
        MATRIX-SIX / SHARED CORE
      </p>

      <h2>Difesa e continuità digitale</h2>

      <p style={{color: "#00FF9D"}}>
        PQC · CCL · BCM — SHADOW LAB
      </p>

      <p>
        {core.tests.passed}/{core.tests.total}
        {" "}test di laboratorio superati.
      </p>

      <p style={{color: "#FFD600"}}>
        RELEASE HOLD · RUNTIME NON COLLEGATO
      </p>

      <p>
        Baseline documentale del Core.
        Non costituisce una verifica di identità,
        un certificato operativo o
        un'autorizzazione di accesso.
      </p>

      <p>
        <a
          style={{color: "#00E5FF"}}
          href={
            "https://github.com/manuelcoletta1-source/" +
            "hbce-ai-joker-c2/commit/" +
            core.core_commit
          }
        >
          Sorgente Core: {core.core_commit.slice(0, 7)}
        </a>
      </p>
    </section>
  );
}
