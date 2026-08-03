ALTER TABLE public.public_questionnaire_templates
  ADD COLUMN IF NOT EXISTS min_required_responses integer NOT NULL DEFAULT 10;

ALTER TABLE public.questionnaires
  ADD COLUMN IF NOT EXISTS min_required_responses integer NOT NULL DEFAULT 0;

UPDATE public.questionnaires q
SET min_required_responses = GREATEST(0, COALESCE(t.min_required_responses, 0))
FROM public.public_questionnaire_templates t
WHERE q.public_template_id = t.id
  AND q.min_required_responses = 0;