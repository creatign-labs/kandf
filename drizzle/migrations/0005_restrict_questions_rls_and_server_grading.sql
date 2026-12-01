-- Remove overly permissive SELECT policy on public.questions (allowed any authenticated user to read all questions and correct_answer)
DROP POLICY IF EXISTS "Authenticated users can view questions" ON public.questions;

-- Ensure unauthenticated callers have no table-level access to questions
REVOKE ALL ON public.questions FROM anon;

-- Securely fetch assessment questions (without correct_answer) for enrolled students or admins
CREATE OR REPLACE FUNCTION public.get_assessment_questions(p_assessment_id uuid)
RETURNS TABLE (
  id uuid,
  question_text text,
  options jsonb,
  order_index integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_course_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT a.course_id INTO v_course_id
  FROM public.assessments a
  WHERE a.id = p_assessment_id;

  IF v_course_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT (
    public.has_role(v_uid, 'admin'::app_role)
    OR public.has_role(v_uid, 'super_admin'::app_role)
    OR EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.student_id = v_uid
        AND e.course_id = v_course_id
        AND e.status IN ('active', 'completed')
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized to view questions for this assessment';
  END IF;

  RETURN QUERY
  SELECT q.id, q.question_text, q.options, q.order_index
  FROM public.questions q
  WHERE q.assessment_id = p_assessment_id
  ORDER BY q.order_index;
END;
$$;

REVOKE ALL ON FUNCTION public.get_assessment_questions(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_assessment_questions(uuid) TO authenticated;

-- Grade an assessment server-side without exposing correct_answer to the client
CREATE OR REPLACE FUNCTION public.submit_assessment_quiz(
  p_student_assessment_id uuid,
  p_answers jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  score integer,
  total_questions integer,
  correct_answers integer,
  passed boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_assessment_id uuid;
  v_course_id uuid;
  v_passing_score integer;
  v_status text;
  v_total_points integer := 0;
  v_earned_points integer := 0;
  v_total_questions integer := 0;
  v_score integer := 0;
  v_passed boolean := false;
  v_q record;
  v_selected text;
  v_is_correct boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT sa.assessment_id, sa.status, a.course_id, a.passing_score
  INTO v_assessment_id, v_status, v_course_id, v_passing_score
  FROM public.student_assessments sa
  JOIN public.assessments a ON a.id = sa.assessment_id
  WHERE sa.id = p_student_assessment_id
    AND sa.student_id = v_uid;

  IF v_assessment_id IS NULL THEN
    RAISE EXCEPTION 'Assessment attempt not found';
  END IF;

  IF v_status = 'completed' THEN
    RAISE EXCEPTION 'Assessment already completed';
  END IF;

  IF NOT (
    public.has_role(v_uid, 'admin'::app_role)
    OR public.has_role(v_uid, 'super_admin'::app_role)
    OR EXISTS (
      SELECT 1
      FROM public.enrollments e
      WHERE e.student_id = v_uid
        AND e.course_id = v_course_id
        AND e.status IN ('active', 'completed')
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized to submit this assessment';
  END IF;

  FOR v_q IN
    SELECT q.id, q.correct_answer, q.points
    FROM public.questions q
    WHERE q.assessment_id = v_assessment_id
    ORDER BY q.order_index
  LOOP
    v_total_questions := v_total_questions + 1;
    v_total_points := v_total_points + v_q.points;

    v_selected := NULLIF(p_answers ->> v_q.id::text, '');
    IF v_selected IS NULL THEN
      SELECT sa_ans.selected_answer INTO v_selected
      FROM public.student_answers sa_ans
      WHERE sa_ans.student_assessment_id = p_student_assessment_id
        AND sa_ans.question_id = v_q.id;
    END IF;

    v_is_correct := (v_selected IS NOT NULL AND v_selected = v_q.correct_answer);
    IF v_is_correct THEN
      v_earned_points := v_earned_points + v_q.points;
    END IF;

    IF v_selected IS NOT NULL THEN
      INSERT INTO public.student_answers (
        student_assessment_id,
        question_id,
        selected_answer,
        is_correct,
        answered_at
      )
      VALUES (
        p_student_assessment_id,
        v_q.id,
        v_selected,
        v_is_correct,
        now()
      )
      ON CONFLICT (student_assessment_id, question_id)
      DO UPDATE SET
        selected_answer = EXCLUDED.selected_answer,
        is_correct = EXCLUDED.is_correct,
        answered_at = EXCLUDED.answered_at;
    END IF;
  END LOOP;

  IF v_total_points > 0 THEN
    v_score := ROUND((v_earned_points::numeric / v_total_points::numeric) * 100)::integer;
  ELSE
    v_score := 0;
  END IF;

  v_passed := v_score >= COALESCE(v_passing_score, 60);

  UPDATE public.student_assessments
  SET
    status = 'completed',
    score = v_score,
    completed_at = now()
  WHERE id = p_student_assessment_id
    AND student_id = v_uid;

  RETURN QUERY SELECT v_score, v_total_questions, v_earned_points, v_passed;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_assessment_quiz(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_assessment_quiz(uuid, jsonb) TO authenticated;