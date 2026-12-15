-- P7-O2 CANDIDATE. New isolated pilot relations; no legacy migration or activation.
BEGIN;
CREATE TABLE public.hbce_contact_object_evidence (
  object_id text PRIMARY KEY CHECK (object_id ~ '^[A-Za-z0-9._:-]{1,160}$'),
  scope_id text NOT NULL,
  contact_record_id text NOT NULL UNIQUE,
  subject_id text NOT NULL,
  onboarding_id text NOT NULL,
  session_id text NOT NULL,
  event_id text NOT NULL UNIQUE REFERENCES public.hbce_onboarding_session_events(event_id),
  channel text NOT NULL CHECK (channel IN ('EMAIL','PHONE')),
  profile text NOT NULL CHECK (profile='HBCE-CONTACT-OBJECT-AES256-GCM-v2-CANDIDATE'),
  verification_evidence_sha256 text NOT NULL CHECK (verification_evidence_sha256 ~ '^[0-9a-f]{64}$'),
  binding_sha256 text NOT NULL CHECK (binding_sha256 ~ '^[0-9a-f]{64}$'),
  ciphertext_sha256 text NOT NULL CHECK (ciphertext_sha256 ~ '^[0-9a-f]{64}$'),
  verified_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (scope_id=onboarding_id), -- pilot scope only, not a qualified tenant registry
  CHECK (contact_record_id='contact_'||event_id),
  CHECK (verified_at<=created_at AND date_trunc('milliseconds',verified_at)=verified_at),
  UNIQUE(session_id,channel),
  UNIQUE(object_id,scope_id,ciphertext_sha256),
  FOREIGN KEY(onboarding_id,subject_id) REFERENCES public.hbce_onboardings(onboarding_id,subject_id),
  FOREIGN KEY(session_id,onboarding_id,subject_id) REFERENCES public.hbce_onboarding_sessions(session_id,onboarding_id,subject_id)
);
CREATE TABLE public.hbce_contact_object_private (
  object_id text PRIMARY KEY,
  scope_id text NOT NULL,
  ciphertext_sha256 text NOT NULL,
  kek_id text NOT NULL CHECK (kek_id ~ '^[A-Za-z0-9._:-]{1,160}$'),
  payload text NOT NULL CHECK (octet_length(payload) BETWEEN 1 AND 8192),
  wrapped_dek text NOT NULL CHECK (octet_length(wrapped_dek) BETWEEN 1 AND 8192),
  CHECK (encode(sha256(convert_to(payload,'UTF8')),'hex')=ciphertext_sha256),
  FOREIGN KEY(object_id,scope_id,ciphertext_sha256)
    REFERENCES public.hbce_contact_object_evidence(object_id,scope_id,ciphertext_sha256)
);
CREATE FUNCTION public.hbce_contact_object_evidence_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'CONTACT_OBJECT_EVIDENCE_IMMUTABLE'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.hbce_onboarding_session_events e
    JOIN public.hbce_onboarding_sessions s ON s.session_id=e.session_id
    WHERE e.event_id=NEW.event_id AND e.session_id=NEW.session_id
      AND e.event_type=CASE NEW.channel WHEN 'EMAIL' THEN 'EMAIL_VERIFIED' ELSE 'PHONE_VERIFIED' END
      AND s.issued_state='STARTED' AND s.issued_at<=NEW.verified_at
      AND NEW.verified_at<=e.occurred_at AND e.occurred_at<=NEW.created_at) THEN
   RAISE EXCEPTION 'CONTACT_OBJECT_EVENT_BINDING_INVALID';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER hbce_contact_object_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON public.hbce_contact_object_evidence
 FOR EACH ROW EXECUTE FUNCTION public.hbce_contact_object_evidence_guard();
CREATE FUNCTION public.hbce_contact_object_private_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN RAISE EXCEPTION 'CONTACT_OBJECT_PRIVATE_MUTATION_HOLD'; END; $$;
CREATE TRIGGER hbce_contact_object_private_guard BEFORE UPDATE OR DELETE ON public.hbce_contact_object_private
 FOR EACH ROW EXECUTE FUNCTION public.hbce_contact_object_private_guard();
CREATE FUNCTION public.hbce_contact_object_require_private() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.hbce_contact_object_private p WHERE p.object_id=NEW.object_id AND p.scope_id=NEW.scope_id AND p.ciphertext_sha256=NEW.ciphertext_sha256) THEN
   RAISE EXCEPTION 'CONTACT_OBJECT_PRIVATE_REQUIRED';
 END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER hbce_contact_object_require_private AFTER INSERT ON public.hbce_contact_object_evidence
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hbce_contact_object_require_private();
COMMIT;
