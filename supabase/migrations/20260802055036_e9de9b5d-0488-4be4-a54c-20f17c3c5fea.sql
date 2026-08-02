CREATE TABLE public.public_questionnaire_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  recommended_respondents integer NOT NULL DEFAULT 10,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.public_questionnaire_templates TO authenticated;
GRANT ALL ON public.public_questionnaire_templates TO service_role;
ALTER TABLE public.public_questionnaire_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public templates read enabled" ON public.public_questionnaire_templates
  FOR SELECT TO authenticated
  USING (enabled OR private.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "public templates admin write" ON public.public_questionnaire_templates
  FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER update_public_questionnaire_templates_updated_at
  BEFORE UPDATE ON public.public_questionnaire_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.public_template_question_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_template_id uuid NOT NULL REFERENCES public.public_questionnaire_templates(id) ON DELETE CASCADE,
  template_id uuid NOT NULL REFERENCES public.question_templates(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (public_template_id, template_id)
);

GRANT SELECT ON public.public_template_question_templates TO authenticated;
GRANT ALL ON public.public_template_question_templates TO service_role;
ALTER TABLE public.public_template_question_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "public tpl links read auth" ON public.public_template_question_templates
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "public tpl links admin write" ON public.public_template_question_templates
  FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));

ALTER TABLE public.questionnaires
  ADD COLUMN creation_method text NOT NULL DEFAULT 'admin',
  ADD COLUMN public_template_id uuid REFERENCES public.public_questionnaire_templates(id) ON DELETE SET NULL,
  ADD COLUMN payment_status text NOT NULL DEFAULT 'paid';

ALTER TABLE public.questionnaires
  ADD CONSTRAINT questionnaires_creation_method_check CHECK (creation_method IN ('admin', 'self_service')),
  ADD CONSTRAINT questionnaires_payment_status_check CHECK (payment_status IN ('unpaid', 'paid'));

UPDATE public.questionnaires SET creation_method = 'admin', payment_status = 'paid';