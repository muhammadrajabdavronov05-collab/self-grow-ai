-- Question packs
CREATE TABLE public.question_packs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_packs TO authenticated;
GRANT ALL ON public.question_packs TO service_role;
ALTER TABLE public.question_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "packs read auth" ON public.question_packs FOR SELECT TO authenticated USING (true);
CREATE POLICY "packs admin write" ON public.question_packs FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));

-- A question optionally belongs to exactly one pack
ALTER TABLE public.questions
  ADD COLUMN pack_id uuid REFERENCES public.question_packs(id) ON DELETE SET NULL;
CREATE INDEX questions_pack_id_idx ON public.questions(pack_id);

-- Question templates
CREATE TABLE public.question_templates (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  description text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_templates TO authenticated;
GRANT ALL ON public.question_templates TO service_role;
ALTER TABLE public.question_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "templates read auth" ON public.question_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "templates admin write" ON public.question_templates FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));

CREATE TABLE public.question_template_packs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES public.question_templates(id) ON DELETE CASCADE,
  pack_id uuid NOT NULL REFERENCES public.question_packs(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, pack_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_template_packs TO authenticated;
GRANT ALL ON public.question_template_packs TO service_role;
ALTER TABLE public.question_template_packs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tpl packs read auth" ON public.question_template_packs FOR SELECT TO authenticated USING (true);
CREATE POLICY "tpl packs admin write" ON public.question_template_packs FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));

CREATE TABLE public.question_template_questions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES public.question_templates(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_id, question_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_template_questions TO authenticated;
GRANT ALL ON public.question_template_questions TO service_role;
ALTER TABLE public.question_template_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tpl questions read auth" ON public.question_template_questions FOR SELECT TO authenticated USING (true);
CREATE POLICY "tpl questions admin write" ON public.question_template_questions FOR ALL TO authenticated
  USING (private.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (private.has_role(auth.uid(), 'admin'::app_role));

-- keep updated_at fresh
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_question_packs_updated_at BEFORE UPDATE ON public.question_packs
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_question_templates_updated_at BEFORE UPDATE ON public.question_templates
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();