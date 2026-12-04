CREATE TABLE public.hbce_ipr_verified_contacts (
  contact_record_id text PRIMARY KEY,

  onboarding_id text NOT NULL,
  subject_id text NOT NULL,
  session_id text NOT NULL,

  event_id text NOT NULL UNIQUE,

  channel text NOT NULL
    CHECK (channel IN ('EMAIL', 'PHONE')),

  key_id text NOT NULL,

  crypto_profile text NOT NULL
    CHECK (
      crypto_profile =
      'HBCE-CONTACT-AES256-GCM-v1'
    ),

  lookup_key_id text NOT NULL,

  lookup_digest text NOT NULL
    CHECK (
      lookup_digest ~ '^[0-9a-f]{64}$'
    ),

  encrypted_envelope text NOT NULL,

  envelope_sha256 text NOT NULL
    CHECK (
      envelope_sha256 ~ '^[0-9a-f]{64}$'
    ),

  verification_evidence_sha256 text NOT NULL
    CHECK (
      verification_evidence_sha256 ~
      '^[0-9a-f]{64}$'
    ),

  verified_at timestamptz NOT NULL,

  created_at timestamptz NOT NULL
    DEFAULT now(),

  CHECK (created_at >= verified_at),

  UNIQUE (session_id, channel),

  FOREIGN KEY (
    onboarding_id,
    subject_id
  ) REFERENCES hbce_onboardings (
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (
    session_id,
    onboarding_id,
    subject_id
  ) REFERENCES hbce_onboarding_sessions (
    session_id,
    onboarding_id,
    subject_id
  ),

  FOREIGN KEY (event_id)
    REFERENCES hbce_onboarding_session_events (
      event_id
    )
);

CREATE INDEX hbce_ipr_verified_contacts_lookup_idx
ON public.hbce_ipr_verified_contacts (
  channel,
  lookup_key_id,
  lookup_digest
);

CREATE INDEX hbce_ipr_verified_contacts_subject_idx
ON public.hbce_ipr_verified_contacts (
  onboarding_id,
  subject_id,
  verified_at
);

CREATE FUNCTION public.hbce_verified_contact_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN

  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION
      'VERIFIED_CONTACT_IMMUTABLE';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM hbce_onboarding_session_events e
    WHERE e.event_id = NEW.event_id
      AND e.session_id = NEW.session_id
      AND e.event_type = CASE NEW.channel
        WHEN 'EMAIL' THEN 'EMAIL_VERIFIED'
        WHEN 'PHONE' THEN 'PHONE_VERIFIED'
      END
  ) THEN
    RAISE EXCEPTION
      'CONTACT_EVENT_BINDING_INVALID';
  END IF;

  RETURN NEW;

END;
$function$;

CREATE TRIGGER hbce_verified_contact_guard
BEFORE INSERT OR UPDATE OR DELETE
ON public.hbce_ipr_verified_contacts
FOR EACH ROW
EXECUTE FUNCTION
  public.hbce_verified_contact_guard();
