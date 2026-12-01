REVOKE ALL ON FUNCTION public.get_assessment_questions(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_assessment_questions(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.submit_assessment_quiz(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_assessment_quiz(uuid, jsonb) TO authenticated, service_role;