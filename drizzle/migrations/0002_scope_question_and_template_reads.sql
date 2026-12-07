DROP POLICY "templates read auth" ON public.question_templates;
DROP POLICY "tpl questions read auth" ON public.question_template_questions;
DROP POLICY "tpl packs read auth" ON public.question_template_packs;

ALTER POLICY "qq read auth" ON public.questionnaire_questions
USING (questionnaire_id IN (
  SELECT id FROM public.questionnaires
  WHERE assigned_to = (SELECT auth.uid()) OR created_by = (SELECT auth.uid())
));

ALTER POLICY "questions read auth" ON public.questions
USING (id IN (
  SELECT question_id FROM public.questionnaire_questions
  WHERE questionnaire_id IN (
    SELECT id FROM public.questionnaires
    WHERE assigned_to = (SELECT auth.uid()) OR created_by = (SELECT auth.uid())
  )
));

ALTER POLICY "public tpl links read auth" ON public.public_template_question_templates
USING (public_template_id IN (
  SELECT id FROM public.public_questionnaire_templates WHERE enabled = true
));