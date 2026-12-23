import type { OnboardingStep } from "@/lib/types";

const gates = [
  ["C01", "Account e contatti", "Informativa, email e telefono."],
  ["C02", "Profilo minimo", "Dati necessari e riferimenti della pratica."],
  ["C03", "Identità", "Fonte, metodo e livello della verifica."],
  ["C04", "Documenti", "Riscontro documentale secondo le regole applicabili."],
  ["C05", "Regole e autorità", "Controllo dei requisiti e dell’autorità competente."],
  ["C06", "Credenziale personale", "Prova di controllo della credenziale da parte del titolare."]
] as const;

// A legacy page number is never proof that an attestation passed.
export function OnboardingStepper(_props: { currentStep?: OnboardingStep }) {
  return (
    <div>
      <h2>Sei controlli per il tuo IPR</h2>
      <p>Guida al percorso V4.1. Gli esiti delle verifiche non sono ancora disponibili.</p>
      <ol className="hbce-stepper" aria-label="Controlli IPR" style={{listStyle:"none", padding:0}}>
        {gates.map(([code, title, detail]) => (
          <li className="hbce-step hbce-step--pending" key={code}>
            <span className="hbce-step__number">{code}</span>
            <span>
              <strong className="hbce-step__title">{title}</strong>
              <span className="hbce-step__text">{detail}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="hbce-divider" />
      <h3>C07 · Certificato IPR</h3>
      <p>Emissione sospesa. Il certificato riunirà le sei attestazioni firmate dello stesso titolare e ciclo. L’accesso ai servizi richiederà una verifica separata.</p>
    </div>
  );
}
