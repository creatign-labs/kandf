-- 1. Server-only helpers
REVOKE EXECUTE ON FUNCTION public.generate_vendor_id() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.generate_invoice_number() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.generate_student_id(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.decrement_batch_seats(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_advance_paid(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_certificate_eligibility(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_vendor_id() TO service_role;
GRANT EXECUTE ON FUNCTION public.generate_invoice_number() TO service_role;
GRANT EXECUTE ON FUNCTION public.generate_student_id(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.decrement_batch_seats(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_advance_paid(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.check_certificate_eligibility(uuid, uuid) TO service_role;

-- 2. Caller checks added at the top of existing functions (body otherwise unchanged)
DO $mig$
DECLARE
  v_def text;
  v_new text;
BEGIN
  -- a student can only check their own booking eligibility
  v_def := pg_get_functiondef('public.check_student_booking_eligibility(uuid)'::regprocedure);
  IF position('can_act_for_student' in v_def) = 0 THEN
    v_new := regexp_replace(v_def, E'\nBEGIN\n', E'\nBEGIN\n  IF NOT public.can_act_for_student(p_student_id) THEN\n    RAISE EXCEPTION ''Not allowed'';\n  END IF;\n');
    IF v_new = v_def THEN RAISE EXCEPTION 'could not patch check_student_booking_eligibility'; END IF;
    EXECUTE v_new;
  END IF;

  -- a user can only check their own login status
  v_def := pg_get_functiondef('public.check_student_login_eligibility(uuid)'::regprocedure);
  IF position('can_act_for_student' in v_def) = 0 THEN
    v_new := regexp_replace(v_def, E'\nBEGIN\n', E'\nBEGIN\n  IF NOT public.can_act_for_student(p_user_id) THEN\n    RAISE EXCEPTION ''Not allowed'';\n  END IF;\n');
    IF v_new = v_def THEN RAISE EXCEPTION 'could not patch check_student_login_eligibility'; END IF;
    EXECUTE v_new;
  END IF;

  -- class availability only for staff or students enrolled in that course
  v_def := pg_get_functiondef('public.get_available_recipe_slots(uuid,uuid,date)'::regprocedure);
  IF position('Only staff or enrolled students' in v_def) = 0 THEN
    v_new := regexp_replace(v_def, E'\nBEGIN\n', E'\nBEGIN\n  -- Only staff or enrolled students may see class availability\n  IF NOT (\n    COALESCE(auth.role(), '''') = ''service_role''\n    OR public.has_role(auth.uid(), ''admin''::app_role)\n    OR public.has_role(auth.uid(), ''super_admin''::app_role)\n    OR public.has_role(auth.uid(), ''chef''::app_role)\n    OR EXISTS (SELECT 1 FROM public.enrollments en WHERE en.student_id = auth.uid() AND en.course_id = p_course_id AND en.status IN (''active'', ''completed''))\n  ) THEN\n    RETURN;\n  END IF;\n');
    IF v_new = v_def THEN RAISE EXCEPTION 'could not patch get_available_recipe_slots'; END IF;
    EXECUTE v_new;
  END IF;

  -- a chef can only confirm bookings assigned to them
  v_def := pg_get_functiondef('public.confirm_batch_completion(date,text,uuid,jsonb,text)'::regprocedure);
  IF position('assigned_chef_ids' in v_def) = 0 THEN
    v_new := replace(v_def, E'AND b.status = ''confirmed''\n', E'AND b.status = ''confirmed''\n      AND (b.assigned_chef_id = v_chef_id OR v_chef_id = ANY (COALESCE(b.assigned_chef_ids, ''{}''::uuid[])))\n');
    IF v_new = v_def THEN RAISE EXCEPTION 'could not patch confirm_batch_completion'; END IF;
    EXECUTE v_new;
  END IF;
END
$mig$;

-- 3. Vendors: only approved, active vendors keep access
CREATE OR REPLACE FUNCTION public.is_active_vendor(_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.vendor_profiles vp
    WHERE vp.user_id = _user_id AND vp.approval_status = 'approved' AND vp.is_active = true
  );
$function$;
REVOKE EXECUTE ON FUNCTION public.is_active_vendor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_vendor(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Vendors can insert jobs" ON public.jobs;
DROP POLICY IF EXISTS "Vendors can manage own jobs" ON public.jobs;
CREATE POLICY "Active vendors can manage own jobs" ON public.jobs
  FOR ALL TO authenticated
  USING ((select public.is_active_vendor((select auth.uid())))
         AND EXISTS (SELECT 1 FROM public.vendor_profiles vp WHERE vp.id = jobs.vendor_id AND vp.user_id = (select auth.uid())))
  WITH CHECK ((select public.is_active_vendor((select auth.uid())))
         AND EXISTS (SELECT 1 FROM public.vendor_profiles vp WHERE vp.id = jobs.vendor_id AND vp.user_id = (select auth.uid())));

DROP POLICY IF EXISTS "Vendors can view released applications for their jobs" ON public.job_applications;
CREATE POLICY "Vendors can view released applications for their jobs" ON public.job_applications
  FOR SELECT TO authenticated
  USING (released_to_vendor = true
         AND (select public.has_role((select auth.uid()), 'vendor'::app_role))
         AND (select public.is_active_vendor((select auth.uid())))
         AND EXISTS (SELECT 1 FROM public.jobs j JOIN public.vendor_profiles vp ON vp.id = j.vendor_id
                     WHERE j.id = job_applications.job_id AND vp.user_id = (select auth.uid())));

DROP POLICY IF EXISTS "Vendors can update vendor_status on released applications" ON public.job_applications;
CREATE POLICY "Vendors can update vendor_status on released applications" ON public.job_applications
  FOR UPDATE TO authenticated
  USING (released_to_vendor = true
         AND (select public.has_role((select auth.uid()), 'vendor'::app_role))
         AND (select public.is_active_vendor((select auth.uid())))
         AND EXISTS (SELECT 1 FROM public.jobs j JOIN public.vendor_profiles vp ON vp.id = j.vendor_id
                     WHERE j.id = job_applications.job_id AND vp.user_id = (select auth.uid())))
  WITH CHECK (released_to_vendor = true
         AND (select public.has_role((select auth.uid()), 'vendor'::app_role))
         AND (select public.is_active_vendor((select auth.uid()))));

DROP POLICY IF EXISTS "Vendors can view released applicant profiles" ON public.profiles;
CREATE POLICY "Vendors can view released applicant profiles" ON public.profiles
  FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'vendor'::app_role))
         AND (select public.is_active_vendor((select auth.uid())))
         AND EXISTS (SELECT 1 FROM public.job_applications ja
                     JOIN public.jobs j ON j.id = ja.job_id
                     JOIN public.vendor_profiles vp ON vp.id = j.vendor_id
                     WHERE ja.student_id = profiles.id AND ja.released_to_vendor = true AND vp.user_id = (select auth.uid())));

DROP POLICY IF EXISTS "Vendors can view released applicant resumes within 30 days" ON public.resumes;
CREATE POLICY "Vendors can view released applicant resumes within 30 days" ON public.resumes
  FOR SELECT TO authenticated
  USING ((select public.has_role((select auth.uid()), 'vendor'::app_role))
         AND (select public.is_active_vendor((select auth.uid())))
         AND EXISTS (SELECT 1 FROM public.job_applications ja
                     JOIN public.jobs j ON j.id = ja.job_id
                     JOIN public.vendor_profiles vp ON vp.id = j.vendor_id
                     WHERE ja.student_id = resumes.student_id AND ja.released_to_vendor = true
                       AND vp.user_id = (select auth.uid())
                       AND ja.released_at IS NOT NULL AND ja.released_at > (now() - '30 days'::interval)));

-- vendor payment rows are created by the server only
DROP POLICY IF EXISTS "Vendors insert own payments" ON public.vendor_payments;

-- 4. Class memberships are created through booking only
DROP POLICY IF EXISTS "Students can insert own memberships" ON public.recipe_batch_memberships;

-- 5. Catalogue visibility
DROP POLICY IF EXISTS "Anyone can view courses" ON public.courses;
CREATE POLICY "Visitors can view active courses" ON public.courses
  FOR SELECT TO anon USING (is_archived = false);
CREATE POLICY "Signed-in users can view courses" ON public.courses
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Anyone can view batches" ON public.batches;
CREATE POLICY "Visitors can view active batches" ON public.batches
  FOR SELECT TO anon USING (is_archived = false);
CREATE POLICY "Signed-in users can view batches" ON public.batches
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "Anyone can view assessments" ON public.assessments;
CREATE POLICY "Signed-in users can view assessments" ON public.assessments
  FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);