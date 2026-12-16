CREATE OR REPLACE FUNCTION public.can_act_for_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.role(), '') = 'service_role'
      OR (
        auth.uid() IS NOT NULL
        AND (
          auth.uid() = p_student_id
          OR public.has_role(auth.uid(), 'admin')
          OR public.has_role(auth.uid(), 'super_admin')
        )
      );
$$;