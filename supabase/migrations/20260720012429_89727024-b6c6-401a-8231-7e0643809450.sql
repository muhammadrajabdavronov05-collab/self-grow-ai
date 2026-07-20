
-- =========== Drop obsolete tables ===========
DROP TABLE IF EXISTS public.reports CASCADE;
DROP TABLE IF EXISTS public.answers CASCADE;
DROP TABLE IF EXISTS public.assignments CASCADE;
DROP TYPE  IF EXISTS public.assignment_status CASCADE;

-- =========== Enums ===========
CREATE TYPE public.questionnaire_status AS ENUM ('open','closed');
CREATE TYPE public.response_status      AS ENUM ('in_progress','completed');

-- =========== questionnaires: add anonymous share fields ===========
ALTER TABLE public.questionnaires
  ADD COLUMN IF NOT EXISTS share_token        text UNIQUE,
  ADD COLUMN IF NOT EXISTS status             public.questionnaire_status NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS closed_at          timestamptz,
  ADD COLUMN IF NOT EXISTS invitation_target  integer NOT NULL DEFAULT 0;

-- Backfill share_token for existing rows
UPDATE public.questionnaires
   SET share_token = upper(substr(replace(gen_random_uuid()::text,'-',''),1,14))
 WHERE share_token IS NULL;

ALTER TABLE public.questionnaires
  ALTER COLUMN share_token SET NOT NULL;

-- =========== responses (anonymous) ===========
CREATE TABLE public.responses (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  questionnaire_id uuid NOT NULL REFERENCES public.questionnaires(id) ON DELETE CASCADE,
  creator_id       uuid NOT NULL,                       -- denormalized owner for fast filtering / RLS
  session_token    text NOT NULL UNIQUE,                -- opaque token held by the anonymous participant
  status           public.response_status NOT NULL DEFAULT 'in_progress',
  started_at       timestamptz NOT NULL DEFAULT now(),
  completed_at     timestamptz,
  meta             jsonb NOT NULL DEFAULT '{}'::jsonb,  -- user agent, etc.
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX responses_questionnaire_idx ON public.responses(questionnaire_id);
CREATE INDEX responses_creator_idx       ON public.responses(creator_id);

GRANT SELECT ON public.responses TO authenticated;
GRANT ALL    ON public.responses TO service_role;

ALTER TABLE public.responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "creator reads own responses"
  ON public.responses FOR SELECT TO authenticated
  USING (auth.uid() = creator_id);

-- =========== response_answers ===========
CREATE TABLE public.response_answers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  response_id  uuid NOT NULL REFERENCES public.responses(id) ON DELETE CASCADE,
  question_id  uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  value        jsonb,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE(response_id, question_id)
);
CREATE INDEX response_answers_response_idx ON public.response_answers(response_id);

GRANT SELECT ON public.response_answers TO authenticated;
GRANT ALL    ON public.response_answers TO service_role;

ALTER TABLE public.response_answers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "creator reads answers on own responses"
  ON public.response_answers FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.responses r
     WHERE r.id = response_answers.response_id
       AND r.creator_id = auth.uid()
  ));

-- =========== aggregate_reports (one per questionnaire) ===========
CREATE TABLE public.aggregate_reports (
  questionnaire_id uuid PRIMARY KEY REFERENCES public.questionnaires(id) ON DELETE CASCADE,
  creator_id       uuid NOT NULL,
  ai_json          jsonb NOT NULL,
  summary          text,
  model            text,
  response_count   integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.aggregate_reports TO authenticated;
GRANT ALL    ON public.aggregate_reports TO service_role;

ALTER TABLE public.aggregate_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "creator reads own aggregate report"
  ON public.aggregate_reports FOR SELECT TO authenticated
  USING (auth.uid() = creator_id);
