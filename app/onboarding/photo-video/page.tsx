"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState
} from "react";

const ENDPOINT = "/api/onboarding/photo-video";

const MAX_BYTES = 1024 * 1024;

const POSES = [
  {
    key: "front",
    title: "Fotografia frontale",
    instruction: "Guarda direttamente la fotocamera."
  },
  {
    key: "left",
    title: "Profilo sinistro",
    instruction: "Mostra il lato sinistro del volto."
  },
  {
    key: "right",
    title: "Profilo destro",
    instruction: "Mostra il lato destro del volto."
  }
] as const;

type Pose = typeof POSES[number]["key"];

type PhotoFiles = Record<Pose, File | null>;

type CustodyStatus =
  | "NOT_STARTED"
  | "STAGING"
  | "COMPLETE"
  | "RECONCILIATION_REQUIRED";

type ServerStatus = {
  custody_status: CustodyStatus;
  submission_allowed: boolean;
  evidence_persisted: boolean | null;
  liveness_verified: false;
  joker_c2_access_status: "denied";
  intent_count: number;
  linked_count: number;
};

const EMPTY_FILES: PhotoFiles = {
  front: null,
  left: null,
  right: null
};

function parseStatus(
  value: unknown
): ServerStatus {
  if (
    typeof value !== "object" ||
    value === null
  ) {
    throw new Error("STATUS_INVALID");
  }

  const data =
    value as Record<string, unknown>;

  const status = data.custody_status;

  if (
    (
      status !== "NOT_STARTED" &&
      status !== "STAGING" &&
      status !== "COMPLETE" &&
      status !== "RECONCILIATION_REQUIRED"
    ) ||
    typeof data.submission_allowed !== "boolean" ||
    data.liveness_verified !== false ||
    data.joker_c2_access_status !== "denied" ||
    typeof data.intent_count !== "number" ||
    typeof data.linked_count !== "number" ||
    !Number.isInteger(data.intent_count) ||
    !Number.isInteger(data.linked_count) ||
    data.intent_count < 0 ||
    data.intent_count > 3 ||
    data.linked_count < 0 ||
    data.linked_count > data.intent_count
  ) {
    throw new Error("STATUS_INVALID");
  }

  if (
    status === "COMPLETE" &&
    (
      data.evidence_persisted !== true ||
      data.intent_count !== 3 ||
      data.linked_count !== 3
    )
  ) {
    throw new Error("STATUS_INVALID");
  }

  if (
    status === "NOT_STARTED" &&
    (
      data.evidence_persisted !== false ||
      data.intent_count !== 0 ||
      data.linked_count !== 0
    )
  ) {
    throw new Error("STATUS_INVALID");
  }

  if (
    (
      status === "STAGING" ||
      status === "RECONCILIATION_REQUIRED"
    ) &&
    data.evidence_persisted !== null
  ) {
    throw new Error("STATUS_INVALID");
  }

  if (
    status !== "NOT_STARTED" &&
    data.submission_allowed
  ) {
    throw new Error("STATUS_INVALID");
  }

  return {
    custody_status: status,
    submission_allowed:
      data.submission_allowed,
    evidence_persisted:
      data.evidence_persisted as boolean | null,
    liveness_verified: false,
    joker_c2_access_status: "denied",
    intent_count: data.intent_count,
    linked_count: data.linked_count
  };
}

export default function Photo3Page() {
  const [files, setFiles] =
    useState<PhotoFiles>(EMPTY_FILES);

  const [previousCertificate, setPreviousCertificate] =
    useState<File | null>(null);

  const [certificate04, setCertificate04] =
    useState<Record<string, unknown> | null>(null);

  const [certificateDownloaded, setCertificateDownloaded] =
    useState(false);

  const [consent, setConsent] =
    useState(false);

  const [status, setStatus] =
    useState<ServerStatus | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [submitting, setSubmitting] =
    useState(false);

  const [uncertain, setUncertain] =
    useState(false);

  const [error, setError] =
    useState("");

  const submitLock = useRef(false);

  const refreshStatus = useCallback(
    async (signal?: AbortSignal) => {
      if (!signal) {
        setLoading(true);
        setStatus(null);
      }

      try {
        const response = await fetch(
          ENDPOINT,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            signal: signal ?? null
          }
        );

        if (
          response.status === 401 ||
          response.status === 403
        ) {
          throw new Error(
            "SESSION_NOT_AUTHORIZED"
          );
        }

        if (!response.ok) {
          throw new Error(
            "STATUS_UNAVAILABLE"
          );
        }

        const body = await response.json();

        if (body.ok !== true) {
          throw new Error(
            "STATUS_UNAVAILABLE"
          );
        }

        const current = parseStatus(body.data);

        if (!signal?.aborted) {
          setStatus(current);

          if (
            current.custody_status !==
            "NOT_STARTED"
          ) {
            setFiles(EMPTY_FILES);
            setConsent(false);
          }
        }

        return current;

      } catch (cause) {
        if (!signal?.aborted) {
          setStatus(null);

          setError(
            cause instanceof Error &&
            cause.message ===
              "SESSION_NOT_AUTHORIZED"
              ? "Sessione non autorizzata. Completa la verifica dei contatti."
              : "Stato della custodia non disponibile. Invio bloccato."
          );
        }

        return null;

      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller =
      new AbortController();

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        return refreshStatus(
          controller.signal
        );
      }
    });

    return () => controller.abort();
  }, [refreshStatus]);

  function selectPhoto(
    pose: Pose,
    file: File | null
  ) {
    setError("");

    if (
      file &&
      (
        !["image/jpeg", "image/png"]
          .includes(file.type) ||
        file.size < 1 ||
        file.size > MAX_BYTES
      )
    ) {
      setFiles(previous => ({
        ...previous,
        [pose]: null
      }));

      setError(
        "Utilizza fotografie JPEG o PNG, massimo 1 MiB per file."
      );

      return;
    }

    setFiles(previous => ({
      ...previous,
      [pose]: file
    }));
  }

  const canEdit =
    !loading &&
    !submitting &&
    !uncertain &&
    status?.custody_status ===
      "NOT_STARTED" &&
    status.submission_allowed;

  const canSubmit =
    canEdit &&
    previousCertificate !== null &&
    consent &&
    POSES.every(
      pose => files[pose.key] !== null
    );

  async function submitPhotos() {
    if (
      !canSubmit ||
      submitLock.current
    ) {
      return;
    }

    submitLock.current = true;

    setSubmitting(true);
    setError("");

    try {
      const form = new FormData();

      for (const pose of POSES) {
        const file = files[pose.key];

        if (!file) {
          throw new Error(
            "PHOTO_MISSING"
          );
        }

        form.set(
          pose.key,
          file
        );
      }

      if (!previousCertificate ||
          previousCertificate.size > 32768) {
        throw new Error("CERT03_REQUIRED");
      }

      form.set("certificate", previousCertificate);
      form.set("consent", "true");

      const response = await fetch(
        ENDPOINT,
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          body: form
        }
      );

      if (
        response.status === 400 ||
        response.status === 413
      ) {
        setError(
          "Fotografie non accettate. Controlla formato, dimensioni e immagini distinte."
        );

        return;
      }

      if (response.status !== 201) {
        throw new Error(
          "CUSTODY_UNCONFIRMED"
        );
      }

      const body = await response.json();

      if (
        body.ok !== true ||
        body.data?.custody_status !==
          "COMPLETE" ||
        body.data?.evidence_persisted !== true ||
        body.data?.liveness_verified !== false ||
        body.data?.joker_c2_access_status !==
          "denied"
      ) {
        throw new Error(
          "CUSTODY_UNCONFIRMED"
        );
      }

      const issued = body.data?.certificate;

      if (
        !issued ||
        issued.payload?.gate !== 4 ||
        typeof issued.payloadSha256 !== "string" ||
        typeof issued.signature !== "string"
      ) {
        throw new Error("CERT04_UNCONFIRMED");
      }

      const confirmed =
        await refreshStatus();

      if (
        confirmed?.custody_status !==
        "COMPLETE"
      ) {
        throw new Error(
          "CUSTODY_UNCONFIRMED"
        );
      }

      setCertificate04(issued);
      setFiles(EMPTY_FILES);
      setConsent(false);

    } catch {
      setUncertain(true);
      setFiles(EMPTY_FILES);
      setConsent(false);

      setError(
        "Esito non confermato. Non ripetere l'invio. Aggiorna lo stato o richiedi assistenza H.B.C.E."
      );

      await refreshStatus();

    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="hbce-container">
      <main className="hbce-main">

        <section className="hbce-hero">
          <p className="hbce-kicker">
            HBCE IPR · GATE 04 DI 06
          </p>

          <h1>
            Acquisizione fotografica
          </h1>

          <p>
            Fornisci tre fotografie nitide:
            frontale, profilo sinistro e
            profilo destro.
            Non è richiesto un video.
          </p>
        </section>

        <section className="hbce-card hbce-card--soft">
          <h2>Stato della custodia</h2>

          <p role="status">
            {loading
              ? "Verifica dello stato in corso..."
              : status?.custody_status ??
                "NON DISPONIBILE"}
          </p>

          {status && (
            <p>
              Evidenze registrate:
              {" "}{status.linked_count}/3
            </p>
          )}

          {status?.custody_status ===
            "NOT_STARTED" &&
            !status.submission_allowed && (
              <p>
                Acquisizione temporaneamente
                disabilitata.
              </p>
            )}

          <button
            className="hbce-btn hbce-btn--ghost"
            type="button"
            disabled={loading || submitting}
            onClick={() => {
              setError("");
              void refreshStatus();
            }}
          >
            Aggiorna stato
          </button>
        </section>

        {status?.custody_status !==
          "COMPLETE" && (
          <section className="hbce-card">
            <div className="hbce-stack">

              <label className="hbce-field">
                <span>Certificato 03 obbligatorio</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={!canEdit}
                  onChange={event => {
                    const file =
                      event.target.files?.[0] ?? null;

                    if (file && file.size > 32768) {
                      setPreviousCertificate(null);
                      setError("Certificato troppo grande.");
                      return;
                    }

                    setPreviousCertificate(file);
                  }}
                />
              </label>

              {POSES.map(pose => (
                <label
                  key={pose.key}
                  className="hbce-field"
                >
                  <span>{pose.title}</span>

                  <small>
                    {pose.instruction}
                  </small>

                  <input
                    type="file"
                    accept="image/jpeg,image/png"
                    capture="user"
                    disabled={!canEdit}
                    onChange={event => {
                      selectPhoto(
                        pose.key,
                        event.target.files?.[0] ??
                          null
                      );
                    }}
                  />

                  <small>
                    {files[pose.key]
                      ? "Fotografia selezionata"
                      : "Nessuna fotografia"}
                    {" · JPEG/PNG · Max 1 MiB"}
                  </small>
                </label>
              ))}

              <label className="hbce-check">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={!canEdit}
                  onChange={event =>
                    setConsent(
                      event.target.checked
                    )
                  }
                />

                <span>
                  Acconsento alla trasmissione
                  delle tre fotografie per la
                  verifica dell&apos;identità
                  nel percorso HBCE-IPR.
                </span>
              </label>

              <a href="/privacy">
                Informazioni sulla privacy
              </a>

              <button
                className="hbce-btn hbce-btn--primary"
                type="button"
                disabled={!canSubmit}
                onClick={submitPhotos}
              >
                {submitting
                  ? "Acquisizione in corso..."
                  : "Invia le tre fotografie"}
              </button>
            </div>
          </section>
        )}

        {error && (
          <section
            className="hbce-card hbce-card--danger"
            role="alert"
          >
            <strong>FAIL_CLOSED</strong>
            <p>{error}</p>
          </section>
        )}

        {status?.custody_status ===
          "COMPLETE" && (
          <section className="hbce-card hbce-card--success">
            <h2>
              Acquisizione completata
            </h2>

            <p>
              La registrazione delle tre
              evidenze è confermata.
              La verifica indipendente
              dell&apos;identità rimane
              obbligatoria.
            </p>

            {certificate04 ? (
              <button
                type="button"
                className="hbce-btn hbce-btn--primary"
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob(
                      [JSON.stringify(certificate04, null, 2)],
                      { type: "application/json" }
                    )
                  );

                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "HBCE-IPR-CERT-04.json";
                  document.body.appendChild(a);
                  a.click();
                  a.remove();

                  setTimeout(
                    () => URL.revokeObjectURL(url),
                    1000
                  );

                  setCertificateDownloaded(true);
                }}
              >
                Scarica CERT-04
              </button>
            ) : (
              <p>
                Emissione CERT-04 non confermata.
                Non ripetere l'acquisizione.
              </p>
            )}

            {certificateDownloaded && (
              <a
                className="hbce-btn hbce-btn--primary"
                href="/onboarding/phase-5"
              >
                Continua al Gate 05
              </a>
            )}
          </section>
        )}

        {status?.custody_status ===
          "STAGING" && (
          <section className="hbce-card">
            <h2>Acquisizione in sospeso</h2>

            <p>
              Aggiorna lo stato.
              Non effettuare un nuovo invio.
            </p>
          </section>
        )}

        {status?.custody_status ===
          "RECONCILIATION_REQUIRED" && (
          <section className="hbce-card hbce-card--danger">
            <h2>
              Riconciliazione necessaria
            </h2>

            <p>
              È richiesto un intervento
              autorizzato H.B.C.E.
            </p>
          </section>
        )}

        <section className="hbce-card hbce-card--soft">
          <h2>Limiti della verifica</h2>

          <p>
            Le fotografie non dimostrano
            autonomamente la presenza in vita,
            l&apos;identità o l&apos;autenticità
            del soggetto.
          </p>

          <p className="hbce-mono">
            liveness_verified: false
          </p>

          <p className="hbce-mono">
            joker_c2_access: DENIED
          </p>
        </section>

      </main>
    </div>
  );
}
