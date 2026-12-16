-- 1. Who may act on behalf of a student: the student, an admin/super admin, or trusted server code.
CREATE OR REPLACE FUNCTION public.can_act_for_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(auth.role(), '') = 'service_role'
      OR session_user IN ('postgres', 'supabase_admin')
      OR (
        auth.uid() IS NOT NULL
        AND (
          auth.uid() = p_student_id
          OR public.has_role(auth.uid(), 'admin')
          OR public.has_role(auth.uid(), 'super_admin')
        )
      );
$$;
REVOKE ALL ON FUNCTION public.can_act_for_student(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_act_for_student(uuid) TO service_role;

-- 2. Add the caller check as the first statement of each booking function (bodies otherwise unchanged).
DO $do$
DECLARE
  v_sig text;
  v_def text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public.book_batch_slot(uuid,uuid,date)',
    'public.book_recipe_slot(uuid,uuid,uuid,date,text)',
    'public.book_recipe_slot_safe(uuid,uuid,uuid)',
    'public.cancel_recipe_booking(uuid,uuid)'
  ] LOOP
    v_def := pg_get_functiondef(v_sig::regprocedure);
    IF position('can_act_for_student' in v_def) = 0 THEN
      v_def := regexp_replace(
        v_def,
        E'\nBEGIN\n',
        E'\nBEGIN\n  IF NOT public.can_act_for_student(p_student_id) THEN\n    RAISE EXCEPTION ''Not allowed to act for this student'' USING ERRCODE = ''42501'';\n  END IF;\n\n'
      );
      IF position('can_act_for_student' in v_def) = 0 THEN
        RAISE EXCEPTION 'Could not add caller check to %', v_sig;
      END IF;
      EXECUTE v_def;
    END IF;
  END LOOP;
END
$do$;

REVOKE EXECUTE ON FUNCTION public.book_batch_slot(uuid,uuid,date) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.book_recipe_slot(uuid,uuid,uuid,date,text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.cancel_recipe_booking(uuid,uuid) FROM PUBLIC, anon;

-- 3. Internal-only functions: no direct calls from signed-in users.
REVOKE EXECUTE ON FUNCTION public.book_recipe_slot_safe(uuid,uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.safe_deduct_inventory(uuid,numeric,uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_payment_schedule(uuid,uuid,numeric,numeric,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_recipe_slot_safe(uuid,uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.safe_deduct_inventory(uuid,numeric,uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_payment_schedule(uuid,uuid,numeric,numeric,integer,integer) TO service_role;

-- 4. Direct table writes that skipped payment / capacity / approval.
DROP POLICY IF EXISTS "Students can insert own addon purchases" ON public.addon_purchases;
DROP POLICY IF EXISTS "Students can update own addon purchases" ON public.addon_purchases;
DROP POLICY IF EXISTS "Students can create bookings" ON public.bookings;
DROP POLICY IF EXISTS "Students can create enrollments" ON public.enrollments;

-- 5. Students cannot change their own approval state.
CREATE OR REPLACE FUNCTION public.guard_profile_protected_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- Only direct API writes are checked; trusted server code and database functions pass.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NOT NULL
     AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.enrollment_status := 'enrolled';
    NEW.documents_verified := false;
  ELSIF NEW.enrollment_status IS DISTINCT FROM OLD.enrollment_status
     OR NEW.documents_verified IS DISTINCT FROM OLD.documents_verified THEN
    RAISE EXCEPTION 'Only staff can change enrollment status or document verification'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_protected_fields ON public.profiles;
CREATE TRIGGER guard_profile_protected_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_protected_fields();

-- 6. Vendors cannot approve or reactivate themselves.
CREATE OR REPLACE FUNCTION public.guard_vendor_profile_protected_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF auth.uid() IS NOT NULL
     AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'super_admin')) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.approval_status := 'pending_payment';
    NEW.is_active := false;
    NEW.vendor_code := NULL;
  ELSIF NEW.approval_status IS DISTINCT FROM OLD.approval_status
     OR NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.vendor_code IS DISTINCT FROM OLD.vendor_code
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Only staff can change a vendor''s approval, active status or vendor code'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_vendor_profile_protected_fields ON public.vendor_profiles;
CREATE TRIGGER guard_vendor_profile_protected_fields
  BEFORE INSERT OR UPDATE ON public.vendor_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_vendor_profile_protected_fields();

-- 7. Only super admins can grant or remove the super admin role.
DROP POLICY IF EXISTS "Admins and super admins can manage all roles" ON public.user_roles;

CREATE POLICY "Super admins can manage all roles" ON public.user_roles
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'super_admin'))
  WITH CHECK (public.has_role(auth.uid(), 'super_admin'));

CREATE POLICY "Admins can view all roles" ON public.user_roles
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can assign roles below super admin" ON public.user_roles
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND role <> 'super_admin');

CREATE POLICY "Admins can update roles below super admin" ON public.user_roles
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND role <> 'super_admin')
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND role <> 'super_admin');

CREATE POLICY "Admins can remove roles below super admin" ON public.user_roles
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND role <> 'super_admin');