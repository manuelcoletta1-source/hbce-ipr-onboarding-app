"use client";

import {
  useState,
  type FormEvent
} from "react";

import EmailOtpVerification
  from "@/components/EmailOtpVerification";

import PhoneOtpVerification
  from "@/components/PhoneOtpVerification";

import {
  normalizeIprV4ContactInput,
  type IprV4ContactInput
} from "@/lib/ipr-v4-contact-intake";

export default function IprV4ContactIntake() {
  const [email, setEmail] =
    useState("");

  const [phone, setPhone] =
    useState("");

  const [contacts, setContacts] =
    useState<IprV4ContactInput | null>(null);

  const [invalid, setInvalid] =
    useState(false);

  const [emailDone, setEmailDone] =
    useState(false);

  const [phoneDone, setPhoneDone] =
    useState(false);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();

    if (contacts) return;

    const value =
      normalizeIprV4ContactInput(email, phone);

    if (!value) {
      setInvalid(true);
      return;
    }

    setInvalid(false);
    setContacts(value);
  }

  return (
    <div className="hbce-card hbce-card--soft">
      <p className="hbce-kicker">
        UNEBDO · Registrazione minima
      </p>

      <h2>Verifica i tuoi recapiti</h2>

      <p className="hbce-small">
        Utilizza la sessione corrente e i servizi
        OTP già esistenti. Non vengono richiesti
        documenti o fotografie.
      </p>

      {!contacts ? (
        <form
          className="hbce-form"
          onSubmit={handleSubmit}
        >
          <label className="hbce-field">
            <span>Indirizzo email</span>

            <input
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              value={email}
              onChange={event => {
                setEmail(event.target.value);
                setInvalid(false);
              }}
            />
          </label>

          <label className="hbce-field">
            <span>Numero di telefono</span>

            <input
              type="tel"
              autoComplete="tel"
              maxLength={32}
              placeholder="+39"
              required
              value={phone}
              onChange={event => {
                setPhone(event.target.value);
                setInvalid(false);
              }}
            />

            <small>
              Inserisci il prefisso internazionale.
            </small>
          </label>

          {invalid ? (
            <p role="alert">
              Controlla email e numero di telefono.
            </p>
          ) : null}

          <button
            type="submit"
            className="hbce-btn hbce-btn--primary"
          >
            Continua con la verifica
          </button>
        </form>
      ) : (
        <>
          <EmailOtpVerification
            emailValue={contacts.email}
            disabled={emailDone}
            onVerified={() => setEmailDone(true)}
          />

          <PhoneOtpVerification
            phoneValue={contacts.phone}
            disabled={phoneDone}
            onVerified={() => setPhoneDone(true)}
          />

          <p className="hbce-small">
            Dopo le verifiche premi nuovamente
            Controlla stato IPR.
            Soltanto il server può confermare
            lo stato canonico della sessione.
          </p>

          <p className="hbce-small">
            Nessun certificato V4 viene emesso
            dai componenti OTP.
          </p>

          <p className="hbce-small">
            Per modificare i recapiti, avvia
            una nuova sessione dalla procedura
            di registrazione.
          </p>
        </>
      )}

      <p className="hbce-small">
        Percorso candidato.
        La verifica dei recapiti non costituisce
        verifica dell'identità civile.
      </p>
    </div>
  );
}
