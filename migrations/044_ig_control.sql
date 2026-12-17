-- Tek rollü kurulumda olağan başlangıç migration'ı olarak uygulanır. Geçmiş satırlara dokunmaz.
CREATE SCHEMA ig_guard;
REVOKE ALL ON SCHEMA ig_guard FROM PUBLIC;
CREATE TABLE ig_guard.roles (
  singleton boolean PRIMARY KEY CHECK(singleton), app oid NOT NULL, verifier oid NOT NULL, settler oid NOT NULL
);
ALTER TABLE public.ig_dispatch
 ADD COLUMN worker uuid, ADD COLUMN generation integer, ADD COLUMN operator_id uuid REFERENCES public.users(id),
 ADD COLUMN permit_hash bytea, ADD COLUMN packet_hash bytea, ADD COLUMN late_packet jsonb, ADD COLUMN request_hash bytea,
 ADD COLUMN outcome text CHECK(outcome IN ('not_processed','settled_no_replay')),
 ADD COLUMN finance text CHECK(finance IN ('recorded','needs_review','no_charge')),
 ADD COLUMN restoration jsonb,
 ADD CONSTRAINT ig_worker_pair UNIQUE(workspace_id,run_id,attempt,started_at,worker,generation);
ALTER TABLE public.ig_clearance
 ADD COLUMN worker uuid, ADD COLUMN generation integer,
 ADD COLUMN provider text, ADD COLUMN request_ref text, ADD COLUMN model text,
 ADD COLUMN input_tokens integer, ADD COLUMN output_tokens integer, ADD COLUMN cost numeric(10,6),
 ADD CONSTRAINT ig_clear_worker FOREIGN KEY(workspace_id,run_id,attempt,started_at,worker,generation)
   REFERENCES public.ig_dispatch(workspace_id,run_id,attempt,started_at,worker,generation),
 ADD CONSTRAINT ig_clear_new CHECK(worker IS NOT NULL AND generation>0 AND generation IS NOT NULL
   AND (cost IS NULL OR (cost>=0 AND cost<10000 AND outcome='settled_no_replay'))) NOT VALID;
CREATE TABLE ig_guard.charges(
  workspace_id uuid NOT NULL,run_id uuid NOT NULL,attempt integer NOT NULL,
  provider text NOT NULL,request_ref text NOT NULL,usage_id bigint UNIQUE NOT NULL REFERENCES public.usage_events(id),
  PRIMARY KEY(workspace_id,run_id,attempt), UNIQUE(provider,request_ref),
  FOREIGN KEY(workspace_id,run_id,attempt) REFERENCES public.ig_dispatch(workspace_id,run_id,attempt)
);
ALTER TABLE public.ig_studio_observations ADD COLUMN experiment_digest text,
 ADD COLUMN measured_account uuid, ADD COLUMN exact_publication boolean,
 ADD CONSTRAINT ig_exact_observation CHECK(measured_account IS NOT NULL AND exact_publication IS TRUE AND
   experiment_digest IS NOT NULL AND experiment_digest ~ '^[a-f0-9]{64}$') NOT VALID;
ALTER TABLE public.ig_arm_media ADD CONSTRAINT ig_media_identity UNIQUE(workspace_id,idea_id,variant,media_id,account_id);
ALTER TABLE public.ig_studio_observations ADD CONSTRAINT ig_observation_identity
 FOREIGN KEY(workspace_id,idea_id,variant,media_ref,measured_account)
 REFERENCES public.ig_arm_media(workspace_id,idea_id,variant,media_id,account_id);

-- Guard the original ledger against indirect removal via a parent cascade.
ALTER TABLE public.ig_dispatch ADD CONSTRAINT ig_retain_dispatch FOREIGN KEY(workspace_id,run_id)
 REFERENCES public.content_idea_runs(workspace_id,id) ON DELETE RESTRICT;
CREATE FUNCTION ig_guard.keep_dispatch() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN RAISE EXCEPTION 'Instagram dispatch retention review required' USING ERRCODE='23503'; END; $$;
CREATE TRIGGER ig_keep_dispatch BEFORE DELETE ON public.ig_dispatch FOR EACH ROW EXECUTE FUNCTION ig_guard.keep_dispatch();

CREATE FUNCTION ig_guard.keep_duration() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF OLD.duration IS NOT NULL AND NEW.duration IS DISTINCT FROM OLD.duration THEN
   RAISE EXCEPTION 'Instagram duration immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER ig_keep_duration BEFORE UPDATE OF duration ON public.ig_arm_media
 FOR EACH ROW EXECUTE FUNCTION ig_guard.keep_duration();

-- No access to these internal helpers for runtime, verifier or settler.
CREATE FUNCTION ig_guard.live(w uuid,r uuid,n int,k uuid,g int) RETURNS boolean
LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.jobs j WHERE j.workspace_id=w AND j.type='ig_method_11'
   AND j.idempotency_key='ig11:'||w||':'||r||':'||n AND j.status='running'
   AND j.attempts=g AND g=1 AND j.payload->>'worker'=k::text
   AND j.locked_at>clock_timestamp()-interval '20 minutes'
   AND j.locked_at<=clock_timestamp() AND j.payload->>'ws'=w::text AND j.payload->>'run'=r::text
   AND j.payload->>'attempt'=n::text AND (n=1 OR j.payload->>'consentFor'=(n-1)::text)
   FOR SHARE)
$$;
CREATE FUNCTION ig_guard.can_pay(w uuid,r uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
 SELECT NOT EXISTS(SELECT 1 FROM public.ig_dispatch d WHERE d.workspace_id=w AND
   (d.state='pending' OR (d.state='reconciled' AND d.outcome IS NULL) OR
     (d.run_id=r AND (d.outcome='settled_no_replay' OR d.finance='needs_review' OR d.processed_at IS NULL OR d.receipt IS NOT NULL))))
$$;
CREATE FUNCTION ig_guard.begin_call(w uuid,r uuid,n int,k uuid,g int,b jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('ideas:'||w,0));
 IF NOT ig_guard.live(w,r,n,k,g) OR NOT ig_guard.can_pay(w,r) THEN RETURN false; END IF;
 INSERT INTO public.ig_dispatch(workspace_id,run_id,attempt,state,worker,generation,operator_id)
 SELECT w,r,n,'pending',k,g,x.ig_operator FROM public.content_idea_runs x
 JOIN public.memberships m ON m.workspace_id=x.workspace_id AND m.user_id=x.ig_operator
 WHERE x.workspace_id=w AND x.id=r AND x.ig_attempt=n AND x.status='running'
 AND x.ig_request IS NOT NULL AND x.ig_input=b AND m.role IN ('owner','admin','editor')
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END; $$;
CREATE FUNCTION ig_guard.permit(w uuid,r uuid,n int,k uuid,g int) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE token uuid:=gen_random_uuid();
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('ideas:'||w,0));
 IF NOT ig_guard.live(w,r,n,k,g) THEN RETURN NULL; END IF;
 UPDATE public.ig_dispatch d SET permit_hash=sha256(uuid_send(token))
 WHERE d.workspace_id=w AND d.run_id=r AND d.attempt=n AND d.worker=k AND d.generation=g
 AND d.state='pending' AND d.permit_hash IS NULL AND d.late_packet IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.ig_clearance v WHERE v.workspace_id=w AND v.run_id=r AND v.attempt=n)
 AND NOT EXISTS(SELECT 1 FROM public.ig_dispatch p WHERE p.workspace_id=w AND p.run_id=r AND p.attempt<>n
   AND (p.outcome='settled_no_replay' OR p.finance='needs_review' OR p.processed_at IS NULL OR (p.state='reconciled' AND p.outcome IS NULL)))
 AND EXISTS(SELECT 1 FROM public.content_idea_runs x JOIN public.memberships m
   ON m.workspace_id=w AND m.user_id=x.ig_operator AND m.role IN ('owner','admin','editor')
   WHERE x.workspace_id=w AND x.id=r AND x.ig_operator=d.operator_id AND x.ig_attempt=n AND x.status='running');
 IF FOUND THEN RETURN token; END IF;
 RETURN NULL;
END; $$;
CREATE FUNCTION ig_guard.book(w uuid,r uuid,n int,p text,ref text,mdl text,ti int,ot int,amount numeric)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE event_id bigint;
BEGIN
 IF p IS NULL OR p NOT IN ('openai','anthropic') OR nullif(btrim(ref),'') IS NULL OR nullif(btrim(mdl),'') IS NULL
    OR ti IS NULL OR ot IS NULL OR ti<0 OR ot<0 OR amount IS NULL OR amount<0 OR (amount>0 AND round(amount,6)=0) OR round(amount,6)>=10000
 THEN RETURN 'needs_review'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('ig-charge:'||p||':'||ref,0));
 IF EXISTS(SELECT 1 FROM public.usage_events WHERE provider=p AND provider_request_id=ref)
    OR EXISTS(SELECT 1 FROM ig_guard.charges WHERE workspace_id=w AND run_id=r AND attempt=n)
 THEN RETURN 'needs_review'; END IF;
 INSERT INTO public.usage_events(workspace_id,provider,model,input_tokens,output_tokens,cost_usd,provider_request_id,is_mock)
 VALUES(w,p,mdl,ti,ot,amount,ref,false) RETURNING id INTO event_id;
 INSERT INTO ig_guard.charges VALUES(w,r,n,p,ref,event_id);
 RETURN 'recorded';
END; $$;
CREATE FUNCTION ig_guard.answer(w uuid,r uuid,n int,k uuid,g int,token uuid,packet jsonb,
 p text,ref text,mdl text,ti int,ot int,amount numeric) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE active boolean; billing text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('ideas:'||w,0));
 active:=ig_guard.live(w,r,n,k,g);
 PERFORM 1 FROM public.ig_dispatch d WHERE d.workspace_id=w AND d.run_id=r AND d.attempt=n
   AND d.worker=k AND d.generation=g AND d.state='pending' AND d.permit_hash=sha256(uuid_send(token))
   AND d.late_packet IS NULL FOR UPDATE;
 IF NOT FOUND OR jsonb_typeof(packet->'drafts') IS DISTINCT FROM 'array'
    OR coalesce(packet->>'input','') !~ '^[a-f0-9]{64}$' OR packet->>'provider' IS DISTINCT FROM p
    OR nullif(btrim(mdl),'') IS NULL OR p IS NULL OR p NOT IN ('openai','anthropic')
    OR jsonb_typeof(packet) IS DISTINCT FROM 'object' OR packet->>'model' IS DISTINCT FROM mdl OR coalesce(length(btrim(ref)),0)=0 OR coalesce(ti,0)<=0 OR coalesce(ot,0)<=0
 THEN RAISE EXCEPTION 'IG_RESPONSE'; END IF;
 IF EXISTS(SELECT 1 FROM public.ig_clearance v WHERE v.workspace_id=w AND v.run_id=r AND v.attempt=n)
 THEN active:=false; END IF;
 IF active THEN billing:=ig_guard.book(w,r,n,p,ref,mdl,ti,ot,amount); END IF;
 UPDATE public.ig_dispatch SET state=CASE WHEN active THEN 'answered' ELSE 'pending' END,
   receipt=CASE WHEN active THEN packet END,late_packet=CASE WHEN NOT active THEN packet END,
   request_hash=sha256(convert_to(ref,'UTF8')),packet_hash=sha256(convert_to(packet::text,'UTF8')),permit_hash=NULL,finance=billing,
   resolved_at=CASE WHEN active THEN clock_timestamp() END
 WHERE workspace_id=w AND run_id=r AND attempt=n;
 RETURN CASE WHEN active THEN 'answered' ELSE 'late' END;
END; $$;
CREATE FUNCTION ig_guard.settle(w uuid,r uuid,n int,actor uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE d public.ig_dispatch%ROWTYPE; v public.ig_clearance%ROWTYPE; billing text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('ideas:'||w,0));
 SELECT * INTO d FROM public.ig_dispatch WHERE workspace_id=w AND run_id=r AND attempt=n FOR UPDATE;
 IF NOT FOUND OR d.state<>'pending' OR d.worker IS NULL OR d.operator_id IS NULL OR actor IS NULL THEN RETURN false; END IF;
 PERFORM 1 FROM public.jobs j WHERE j.workspace_id=w AND j.type='ig_method_11'
   AND j.idempotency_key='ig11:'||w||':'||r||':'||n AND j.status IN ('done','failed') FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT c.* INTO v FROM public.ig_clearance c JOIN public.memberships m
   ON m.workspace_id=c.workspace_id AND m.user_id=c.verified_by AND m.role IN ('owner','admin')
   JOIN public.memberships a ON a.workspace_id=w AND a.user_id=actor AND a.role IN ('owner','admin')
 WHERE c.workspace_id=w AND c.run_id=r AND c.attempt=n AND c.started_at=d.started_at
   AND c.worker=d.worker AND c.generation=d.generation
   AND c.stopped_at>=d.started_at AND c.provider_terminal_at>=d.started_at
   AND c.verified_at BETWEEN greatest(c.stopped_at,c.provider_terminal_at) AND clock_timestamp()
   AND c.evidence_digest ~ '^[a-f0-9]{64}$' FOR SHARE OF c,m,a;
 IF NOT FOUND OR v.outcome NOT IN ('not_processed','settled_no_replay') OR
    (d.late_packet IS NOT NULL AND (v.provider IS DISTINCT FROM d.late_packet->>'provider'
      OR v.model IS DISTINCT FROM d.late_packet->>'model'
      OR sha256(convert_to(v.request_ref,'UTF8')) IS DISTINCT FROM d.request_hash)) OR
    (v.outcome='not_processed' AND (d.late_packet IS NOT NULL OR v.cost IS NOT NULL)) THEN RETURN false; END IF;
 billing:=CASE WHEN v.outcome='not_processed' THEN 'no_charge'
   ELSE ig_guard.book(w,r,n,v.provider,v.request_ref,v.model,v.input_tokens,v.output_tokens,v.cost) END;
 UPDATE public.ig_dispatch SET state=CASE WHEN late_packet IS NULL THEN 'reconciled' ELSE 'answered' END,resolved_by=actor,resolved_at=clock_timestamp(),
    processed_at=CASE WHEN late_packet IS NULL THEN clock_timestamp() END,
    receipt=late_packet,late_packet=NULL,permit_hash=NULL,outcome=v.outcome,finance=billing
 WHERE workspace_id=w AND run_id=r AND attempt=n;
 RETURN true;
END; $$;
CREATE FUNCTION ig_guard.consume(w uuid,r uuid,n int,h text,restored jsonb,k uuid,g int,actor uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('ideas:'||w,0));
 IF k IS NOT NULL THEN
   IF NOT ig_guard.live(w,r,n,k,g) THEN RETURN false; END IF;
 ELSE
   IF NOT EXISTS(SELECT 1 FROM public.memberships WHERE workspace_id=w AND user_id=actor AND role IN ('owner','admin'))
      OR NOT EXISTS(SELECT 1 FROM public.jobs WHERE workspace_id=w AND type='ig_method_11'
          AND idempotency_key='ig11:'||w||':'||r||':'||n AND status IN ('done','failed')) THEN RETURN false; END IF;
 END IF;
 UPDATE public.ig_dispatch SET processed_at=clock_timestamp(),receipt=NULL,restoration=restored
 WHERE workspace_id=w AND run_id=r AND attempt=n AND processed_at IS NULL
   AND (state='answered' OR (state='reconciled' AND outcome='settled_no_replay'))
   AND (k IS NULL OR (worker=k AND generation=g)) AND receipt IS NOT NULL
   AND packet_hash=sha256(convert_to(receipt::text,'UTF8')) AND encode(packet_hash,'hex')=h;
 RETURN FOUND;
END; $$;

-- Fail closed on catalog drift. The new NOT VALID checks deliberately leave historical rows untouched.
CREATE TABLE ig_guard.code_seal (proc oid PRIMARY KEY,hash bytea NOT NULL);
INSERT INTO ig_guard.code_seal SELECT oid,sha256(convert_to(pg_get_functiondef(oid),'UTF8'))
 FROM pg_proc WHERE pronamespace='ig_guard'::regnamespace;
-- Tek rollü kurulum: uygulama veritabanına tablo sahibi olarak bağlanır. Rol ayrımı denetimi yoktur;
-- yetki ve iş kuralları uygulama katmanında (üyelik rolü, onay kayıtları) uygulanır.
CREATE FUNCTION ig_guard.ready(actor oid) RETURNS boolean LANGUAGE sql STABLE
SET search_path=pg_catalog,pg_temp AS $$
 SELECT (SELECT count(*) FROM public.schema_migrations WHERE name IN
   ('041_instagram_method.sql','042_ig_review.sql','043_ig_recovery.sql','044_ig_control.sql'))=4
 AND to_regclass('public.ig_dispatch') IS NOT NULL AND to_regclass('public.ig_brand_binding') IS NOT NULL
 AND to_regclass('ig_guard.charges') IS NOT NULL
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ig_guard FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA ig_guard FROM PUBLIC;
