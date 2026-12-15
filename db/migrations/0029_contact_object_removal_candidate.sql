-- P7-O3 candidate: logical removal of current private rows only.
-- Trusted DB owner provisions externally verified decisions. No runtime grants.
BEGIN;
CREATE TABLE public.hbce_contact_object_removal_authorizations (
  authorization_id text PRIMARY KEY CHECK (authorization_id ~ '^[A-Za-z0-9._:-]{1,160}$'),
  object_id text NOT NULL,
  scope_id text NOT NULL,
  ciphertext_sha256 text NOT NULL,
  decision_sha256 text NOT NULL CHECK (decision_sha256 ~ '^[0-9a-f]{64}$'),
  retention_policy_sha256 text NOT NULL CHECK (retention_policy_sha256 ~ '^[0-9a-f]{64}$'),
  approved_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK (expires_at>approved_at AND expires_at<=approved_at+interval '24 hours'),
  UNIQUE(authorization_id,object_id,scope_id,ciphertext_sha256),
  FOREIGN KEY(object_id,scope_id,ciphertext_sha256)
    REFERENCES public.hbce_contact_object_evidence(object_id,scope_id,ciphertext_sha256)
);
CREATE TABLE public.hbce_contact_object_removal_receipts (
  object_id text PRIMARY KEY,
  scope_id text NOT NULL,
  ciphertext_sha256 text NOT NULL,
  authorization_id text NOT NULL UNIQUE,
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[0-9a-f]{64}$'),
  removed_at timestamptz NOT NULL,
  FOREIGN KEY(authorization_id,object_id,scope_id,ciphertext_sha256)
    REFERENCES public.hbce_contact_object_removal_authorizations(authorization_id,object_id,scope_id,ciphertext_sha256)
);
CREATE TRIGGER hbce_contact_removal_auth_immutable BEFORE UPDATE OR DELETE ON public.hbce_contact_object_removal_authorizations
 FOR EACH ROW EXECUTE FUNCTION public.hbce_reject_append_only_mutation();
CREATE TRIGGER hbce_contact_removal_receipt_immutable BEFORE UPDATE OR DELETE ON public.hbce_contact_object_removal_receipts
 FOR EACH ROW EXECUTE FUNCTION public.hbce_reject_append_only_mutation();
CREATE OR REPLACE FUNCTION public.hbce_contact_object_private_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION 'CONTACT_OBJECT_PRIVATE_MUTATION_HOLD'; END IF;
 IF TG_OP='INSERT' THEN
   PERFORM 1 FROM public.hbce_contact_object_evidence e WHERE e.object_id=NEW.object_id FOR UPDATE;
   IF EXISTS(SELECT 1 FROM public.hbce_contact_object_removal_receipts r WHERE r.object_id=NEW.object_id) THEN
     RAISE EXCEPTION 'CONTACT_OBJECT_REMOVED';
   END IF;
   RETURN NEW;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.hbce_contact_object_removal_receipts r
   JOIN public.hbce_contact_object_removal_authorizations a USING(authorization_id,object_id,scope_id,ciphertext_sha256)
   WHERE r.object_id=OLD.object_id AND r.scope_id=OLD.scope_id AND r.ciphertext_sha256=OLD.ciphertext_sha256
   AND a.approved_at<=r.removed_at AND a.expires_at>r.removed_at
   AND a.expires_at>clock_timestamp() AND r.removed_at<=clock_timestamp()) THEN
   RAISE EXCEPTION 'CONTACT_OBJECT_PRIVATE_MUTATION_HOLD';
 END IF;
 RETURN OLD;
END; $$;
CREATE TRIGGER hbce_contact_object_no_recreation BEFORE INSERT ON public.hbce_contact_object_private
 FOR EACH ROW EXECUTE FUNCTION public.hbce_contact_object_private_guard();
CREATE FUNCTION public.hbce_contact_object_require_removed() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.hbce_contact_object_private p WHERE p.object_id=NEW.object_id) THEN
   RAISE EXCEPTION 'CONTACT_OBJECT_REMOVAL_UNCONFIRMED';
 END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER hbce_contact_object_require_removed AFTER INSERT ON public.hbce_contact_object_removal_receipts
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.hbce_contact_object_require_removed();
CREATE FUNCTION public.hbce_remove_contact_object(p_authorization text,p_object text,p_scope text,p_ciphertext text,p_request text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE
 a public.hbce_contact_object_removal_authorizations%ROWTYPE;
 r public.hbce_contact_object_removal_receipts%ROWTYPE;
 t timestamptz;
 n integer;
BEGIN
 IF p_request IS NULL OR p_request !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'CONTACT_REMOVAL_REQUEST_INVALID'; END IF;
 PERFORM 1 FROM public.hbce_contact_object_evidence e
  WHERE e.object_id=p_object AND e.scope_id=p_scope AND e.ciphertext_sha256=p_ciphertext FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTACT_REMOVAL_SCOPE_DENIED'; END IF;
 SELECT * INTO a FROM public.hbce_contact_object_removal_authorizations x
  WHERE x.authorization_id=p_authorization AND x.object_id=p_object AND x.scope_id=p_scope AND x.ciphertext_sha256=p_ciphertext;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTACT_REMOVAL_AUTHORITY_DENIED'; END IF;
 SELECT * INTO r FROM public.hbce_contact_object_removal_receipts x WHERE x.object_id=p_object;
 IF FOUND THEN
   IF r.authorization_id=p_authorization AND r.request_sha256=p_request
    AND NOT EXISTS(SELECT 1 FROM public.hbce_contact_object_private p WHERE p.object_id=p_object) THEN
      RETURN 'ALREADY_REMOVED';
   END IF;
   RAISE EXCEPTION 'CONTACT_REMOVAL_CONFLICT';
 END IF;
 t:=clock_timestamp();
 IF a.approved_at>t OR a.expires_at<=t THEN RAISE EXCEPTION 'CONTACT_REMOVAL_AUTHORITY_EXPIRED'; END IF;
 INSERT INTO public.hbce_contact_object_removal_receipts(object_id,scope_id,ciphertext_sha256,authorization_id,request_sha256,removed_at)
 VALUES(p_object,p_scope,p_ciphertext,p_authorization,p_request,t);
 DELETE FROM public.hbce_contact_object_private p WHERE p.object_id=p_object AND p.scope_id=p_scope AND p.ciphertext_sha256=p_ciphertext;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'CONTACT_REMOVAL_UNCONFIRMED'; END IF;
 RETURN 'REMOVED_CURRENT_ROW';
END; $$;
REVOKE ALL ON public.hbce_contact_object_removal_authorizations,public.hbce_contact_object_removal_receipts FROM PUBLIC;
REVOKE ALL ON FUNCTION public.hbce_remove_contact_object(text,text,text,text,text) FROM PUBLIC;
COMMIT;
