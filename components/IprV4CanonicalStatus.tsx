"use client";

import {
  useRef,
  useState
} from "react";

import {
  parseIprCanonicalStatusView,
  type IprCanonicalStatusView
} from "@/lib/ipr-v4-canonical-status-view";

type DisplayState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "unavailable" }
  | {
      kind: "snapshot";
      value: IprCanonicalStatusView;
    };

export default function IprV4CanonicalStatus() {

  const [state, setState] =
    useState<DisplayState>({
      kind: "idle"
    });

  const inFlight = useRef(false);

  async function refresh() {

    if (inFlight.current) {
      return;
    }

    inFlight.current = true;

    // Discard any earlier displayed snapshot.

    setState({
      kind: "loading"
    });

    try {

      const response = await fetch(
        "/api/onboarding/status",
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: {
            Accept: "application/json"
          }
        }
      );

      if (
        response.status !== 200 ||
        !response.headers
          .get("content-type")
          ?.includes("application/json")
      ) {
        setState({
          kind: "unavailable"
        });

        return;
      }

      const value =
        parseIprCanonicalStatusView(
          await response.json()
        );

      if (!value) {
        setState({
          kind: "unavailable"
        });

        return;
      }

      setState({
        kind: "snapshot",
        value
      });

    } catch {

      setState({
        kind: "unavailable"
      });

    } finally {

      inFlight.current = false;

    }
  }

  return (
    <section
      aria-labelledby="ipr-canonical-status-title"
      style={{
        marginTop: "24px",
        padding: "20px",
        background: "#060b10",
        border: "1px solid #16454c",
        borderRadius: "12px",
        color: "#e5fcff"
      }}
    >
      <p style={{
        color: "#00f5ff",
        letterSpacing: "0.12em",
        fontSize: "12px",
        fontWeight: 700
      }}>
        MATRIX-SIX / CANONICAL STATE
      </p>

      <h2 id="ipr-canonical-status-title">
        Posizione canonica IPR
      </h2>

      <p>
        Consulta lo stato associato alla
        tua sessione corrente.
      </p>

      <button
        type="button"
        onClick={() => void refresh()}
        disabled={state.kind === "loading"}
        style={{
          padding: "12px 16px",
          background: "#060b10",
          border: "1px solid #00f5ff",
          borderRadius: "8px",
          color: "#00f5ff",
          cursor: "pointer"
        }}
      >
        {state.kind === "loading"
          ? "Consultazione in corso"
          : "Aggiorna posizione IPR"}
      </button>

      <div
        role="status"
        aria-live="polite"
        style={{
          marginTop: "16px"
        }}
      >
        {state.kind === "idle" && (
          <p>Stato non ancora consultato.</p>
        )}

        {state.kind === "loading" && (
          <p>Verifica della risposta server.</p>
        )}

        {state.kind === "unavailable" && (
          <p style={{color: "#ffd600"}}>
            Stato non disponibile.
            Verifica la sessione e riprova.
          </p>
        )}

        {state.kind === "snapshot" && (
          <>
            <p style={{color: "#00f5ff"}}>
              Ultima risposta del server
            </p>

            <dl>
              <dt>Revisione canonica</dt>
              <dd>{state.value.revision}</dd>

              <dt>Stato dei recapiti</dt>
              <dd>
                {state.value.contactState ===
                  "CONTACT_VERIFIED"
                  ? "Recapiti confermati"
                  : "Registrazione avviata"}
              </dd>

              <dt>Identità preesistente</dt>
              <dd>
                {state.value.reconciliationRequired
                  ? "Riconciliazione necessaria"
                  : "Nessuno stato legacy rilevato"}
              </dd>
            </dl>
          </>
        )}

        <p style={{
          color: "#ffd600",
          fontWeight: 700
        }}>
          AUTORITÀ OPERATIVA: HOLD
        </p>

        <p>
          Questa consultazione non certifica
          l'identità civile, non emette
          credenziali e non concede accesso
          a JOKER-C2.
        </p>

        <small style={{color: "#8ba6b0"}}>
          La risposta visualizzata è una
          fotografia dello stato al momento
          della consultazione, non una
          garanzia di validità corrente.
        </small>
      </div>
    </section>
  );
}
