"use client";
import { useState } from "react";
import { OnboardingStartClient } from "@/components/OnboardingStartClient";
import EmailOtpVerification from "@/components/EmailOtpVerification";
import PhoneOtpVerification from "@/components/PhoneOtpVerification";

const profiles = {
  Personal: "Spazio personale. Occorrono credenziale del titolare e autorizzazione esplicita.",
  B2B: "Impresa. Servono organizzazione, ruolo, delega valida e limiti di spesa applicabili.",
  B2G: "Ente pubblico. Servono competenza, procedimento e mandato istituzionale verificati.",
  IOSPACE: "Confine di esecuzione. Ogni comando richiede risorsa, scopo e mandato verificati al momento dell’effetto."
};
const gates = ["Account e contatti", "Profilo minimo", "Identità", "Documenti", "Regole e autorità", "Credenziale personale", "Certificato composto"];
type View = "home" | "start" | "contacts" | "access";

export function Journey({contacts}: {contacts: boolean}) {
  const [view, setView] = useState<View>(contacts ? "contacts" : "home");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [emailDone, setEmailDone] = useState(false);
  const [profile, select] = useState<keyof typeof profiles>("Personal");
  const [message, report] = useState("");
  const [busy, lock] = useState(false);
  async function check() {
    lock(true);
    report("Controllo della sessione…");
    try {
      const response = await fetch("/api/percorso-ipr", {cache:"no-store"});
      const data = await response.json();
      report(response.ok && data.contact === true
        ? "Sessione con contatti verificati. Le attestazioni successive restano da qualificare. Nessun certificato emesso qui."
        : response.status === 401 ? "Sessione assente o scaduta. Avvia il percorso."
        : response.status === 403 ? "Sessione non autorizzata. Verifica entrambi i contatti."
        : "Verifica indisponibile. Percorso sospeso.");
    } catch { report("Verifica indisponibile. Percorso sospeso."); }
    finally { lock(false); }
  }
  return <section lang="it" style={{maxWidth:760,margin:"2rem auto",padding:"1rem"}}>
    <p>HBCE / V4.1 · SVILUPPO</p>
    <h1>Identità IPR e accesso a JOKER-C2</h1>
    <p>Usa esclusivamente recapiti di prova autorizzati. Emissione C07 e runtime disabilitati.</p>
    <div className="hbce-actions">
      <button className="hbce-btn" disabled={busy} onClick={()=>setView("start")}>Crea IPR</button>
      <button className="hbce-btn" disabled={busy} onClick={()=>setView("contacts")}>Riprendi verifica</button>
      <button className="hbce-btn" disabled={busy} onClick={()=>setView("access")}>Accesso JOKER-C2</button>
    </div>
    {view==="start" && <><h2>Avvia una sessione</h2><OnboardingStartClient v41 /></>}
    {view==="contacts" && <div>
      <h2>C01 · Email e SMS</h2>
      <label>Email di prova <input type="email" value={email} disabled={emailDone} onChange={e=>setEmail(e.target.value)} /></label>
      {!emailDone && <EmailOtpVerification key={email} emailValue={email} onVerified={()=>setEmailDone(true)} />}
      {emailDone && <>
        <label>Telefono con prefisso internazionale <input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} /></label>
        <PhoneOtpVerification key={phone} phoneValue={phone} onVerified={()=>void check()} />
      </>}
    </div>}
    {view==="access" && <div>
      <h2>Contesto richiesto</h2>
      {Object.keys(profiles).map(p=><button key={p} className="hbce-btn" aria-pressed={profile===p} onClick={()=>select(p as keyof typeof profiles)}>{p}</button>)}
      <p>{profiles[profile]}</p>
      <strong>Accesso chiuso. La scelta del contesto non assegna alcun permesso.</strong>
    </div>}
    <p><button className="hbce-btn" disabled={busy} onClick={()=>void check()}>Controlla lo stato dei contatti</button></p>
    <p role="status">{message}</p>
    <h2>Percorso previsto</h2>
    <ol>{gates.map((gate,i)=><li key={gate}>C0{i+1} · {gate} — {i===0?"verifica dei contatti":"non attivo"}</li>)}</ol>
  </section>;
}
