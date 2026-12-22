-- ============ 1. Recipe-wise attendance ============
CREATE TABLE public.recipe_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  student_id uuid NOT NULL,
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  class_date date NOT NULL,
  time_slot text,
  status text NOT NULL CHECK (status IN ('present','absent')),
  marked_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, recipe_id)
);
CREATE INDEX recipe_attendance_student_idx ON public.recipe_attendance (student_id, class_date DESC);
CREATE INDEX recipe_attendance_recipe_idx ON public.recipe_attendance (recipe_id);
GRANT SELECT ON public.recipe_attendance TO authenticated;
GRANT ALL ON public.recipe_attendance TO service_role;
ALTER TABLE public.recipe_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff and the student can view recipe attendance" ON public.recipe_attendance
  FOR SELECT TO authenticated
  USING (
    student_id = (select auth.uid())
    OR (select public.has_role((select auth.uid()), 'chef'::app_role))
    OR (select public.has_role((select auth.uid()), 'admin'::app_role))
    OR (select public.has_role((select auth.uid()), 'super_admin'::app_role))
    OR (select public.has_permission((select auth.uid()), 'mark_attendance'))
    OR (select public.has_permission((select auth.uid()), 'view_attendance_reports'))
  );

-- The day-level attendance row must not complete every recipe once recipe-wise marks exist
CREATE OR REPLACE FUNCTION public.mark_recipes_completed_on_attendance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('app.recipe_wise_attendance', true) = '1' THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.recipe_attendance ra WHERE ra.student_id = NEW.student_id AND ra.class_date = NEW.class_date) THEN
    RETURN NEW;
  END IF;
  IF NEW.status = 'present' THEN
    INSERT INTO public.student_recipe_progress (student_id, recipe_id, status, completed_at)
    SELECT NEW.student_id, rid, 'completed', now()
    FROM (
      SELECT DISTINCT unnest(
        CASE
          WHEN b.recipe_id IS NOT NULL THEN array_append(COALESCE(b.recipe_ids, '{}'::uuid[]), b.recipe_id)
          ELSE COALESCE(b.recipe_ids, '{}'::uuid[])
        END
      ) AS rid
      FROM public.bookings b
      WHERE b.student_id = NEW.student_id
        AND b.booking_date = NEW.class_date
        AND b.status IN ('confirmed', 'completed')
    ) src
    WHERE src.rid IS NOT NULL
    ON CONFLICT (student_id, recipe_id) DO UPDATE
      SET status = 'completed',
          completed_at = COALESCE(public.student_recipe_progress.completed_at, EXCLUDED.completed_at),
          updated_at = now();
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_attendance_after_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_batch_status text;
BEGIN
  -- Class confirmation closes a booking only after every recipe in it is marked
  IF current_setting('app.recipe_wise_attendance', true) = '1' THEN
    RETURN NEW;
  END IF;

  SELECT rb.status INTO v_batch_status
  FROM recipe_batches rb
  JOIN recipe_batch_memberships rbm ON rbm.recipe_batch_id = rb.id
  WHERE rbm.booking_id = NEW.batch_id
  LIMIT 1;

  IF v_batch_status = 'completed' THEN
    RAISE EXCEPTION 'Cannot modify attendance for a completed batch';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.confirm_batch_completion(p_batch_date date, p_time_slot text, p_recipe_id uuid, p_attendance jsonb, p_session_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_chef_id uuid := auth.uid();
  v_new jsonb;
  v_entry jsonb;
  v_student_id uuid;
  v_booking_id uuid;
  v_status text;
  v_present_count integer := 0;
  v_no_show_count integer;
  v_ingredient record;
  v_recipe_batch_id uuid;
  v_recipe_title text;
  v_session_label text;
  v_total integer;
  v_marked integer;
  v_any_present boolean;
  v_final text;
BEGIN
  IF NOT has_role(v_chef_id, 'chef'::app_role) THEN
    RAISE EXCEPTION 'Only chefs can confirm batch completion';
  END IF;

  PERFORM set_config('app.recipe_wise_attendance', '1', true);

  SELECT rb.id INTO v_recipe_batch_id
  FROM recipe_batches rb
  WHERE rb.recipe_id = p_recipe_id
    AND rb.batch_date = p_batch_date
    AND rb.time_slot = p_time_slot
    AND rb.status = 'scheduled'
  LIMIT 1;

  -- Only students booked for this date, slot and recipe who are not yet marked for it
  SELECT COALESCE(jsonb_agg(x.j), '[]'::jsonb) INTO v_new
  FROM (
    SELECT DISTINCT ON (b.id)
      jsonb_build_object('student_id', b.student_id, 'booking_id', b.id, 'status', e->>'status', 'course_id', b.course_id) AS j
    FROM jsonb_array_elements(p_attendance) e
    JOIN bookings b ON b.id = (e->>'booking_id')::uuid
    WHERE b.booking_date = p_batch_date
      AND b.time_slot = p_time_slot
      AND b.student_id = (e->>'student_id')::uuid
      AND b.status = 'confirmed'
      AND e->>'status' IN ('present', 'absent')
      AND (
        (p_recipe_id IS NULL AND b.recipe_id IS NULL AND COALESCE(array_length(b.recipe_ids, 1), 0) = 0)
        OR p_recipe_id = b.recipe_id
        OR p_recipe_id = ANY (COALESCE(b.recipe_ids, '{}'::uuid[]))
      )
      AND NOT EXISTS (
        SELECT 1 FROM recipe_attendance ra WHERE ra.booking_id = b.id AND ra.recipe_id = p_recipe_id
      )
    ORDER BY b.id
  ) x;

  IF jsonb_array_length(v_new) = 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Batch not found or already completed');
  END IF;

  IF p_recipe_id IS NOT NULL THEN
    SELECT title INTO v_recipe_title FROM recipes WHERE id = p_recipe_id;
  END IF;
  v_session_label := COALESCE(v_recipe_title, 'your session') || ' (' || p_time_slot || ' on ' || to_char(p_batch_date, 'Mon DD, YYYY') || ')';

  SELECT count(*) INTO v_present_count FROM jsonb_array_elements(v_new) e WHERE e->>'status' = 'present';

  IF p_recipe_id IS NOT NULL AND v_present_count > 0 THEN
    FOR v_ingredient IN
      SELECT ri.inventory_id, ri.quantity_per_student, i.current_stock, i.name, i.unit
      FROM recipe_ingredients ri
      JOIN inventory i ON i.id = ri.inventory_id
      WHERE ri.recipe_id = p_recipe_id
    LOOP
      IF v_ingredient.current_stock < (v_ingredient.quantity_per_student * v_present_count) THEN
        RETURN jsonb_build_object(
          'success', false,
          'message', format('Insufficient inventory: %s needs %s %s, only %s available',
            v_ingredient.name,
            (v_ingredient.quantity_per_student * v_present_count)::text,
            v_ingredient.unit,
            v_ingredient.current_stock::text
          )
        );
      END IF;
    END LOOP;
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(v_new)
  LOOP
    v_student_id := (v_entry->>'student_id')::uuid;
    v_booking_id := (v_entry->>'booking_id')::uuid;
    v_status := v_entry->>'status';

    IF p_recipe_id IS NOT NULL THEN
      -- One attendance status per recipe
      INSERT INTO recipe_attendance (booking_id, student_id, recipe_id, class_date, time_slot, status, marked_by)
      VALUES (v_booking_id, v_student_id, p_recipe_id, p_batch_date, p_time_slot, v_status, v_chef_id);

      IF v_status = 'present' THEN
        PERFORM mark_recipe_complete_by_chef(v_student_id, p_recipe_id);
      END IF;

      SELECT count(*) INTO v_total
      FROM (
        SELECT DISTINCT rid
        FROM bookings b, unnest(array_append(COALESCE(b.recipe_ids, '{}'::uuid[]), b.recipe_id)) rid
        WHERE b.id = v_booking_id AND rid IS NOT NULL
      ) r;

      SELECT count(*), COALESCE(bool_or(ra.status = 'present'), false)
      INTO v_marked, v_any_present
      FROM recipe_attendance ra
      WHERE ra.booking_id = v_booking_id;

      v_final := CASE
        WHEN v_marked < v_total THEN NULL
        WHEN v_any_present THEN 'present'
        ELSE 'absent'
      END;
    ELSE
      v_final := v_status;
    END IF;

    IF v_status = 'present' THEN
      INSERT INTO notifications (user_id, title, message, type)
      VALUES (
        v_student_id,
        'Attendance Confirmed',
        'Great work! Your attendance for ' || v_session_label || ' has been marked as Present and your recipe progress has been updated. Next step: head to "My Bookings" to book your next session.',
        'success'
      );
    ELSIF v_final IS DISTINCT FROM 'absent' THEN
      INSERT INTO notifications (user_id, title, message, type)
      VALUES (
        v_student_id,
        'Recipe Missed',
        'You were marked Absent for ' || v_session_label || '. This recipe stays pending. Next step: rebook it from "My Bookings".',
        'alert'
      );
    END IF;

    IF v_final = 'present' THEN
      UPDATE bookings SET status = 'attended', updated_at = now() WHERE id = v_booking_id;

      INSERT INTO attendance (student_id, batch_id, class_date, status, marked_by)
      VALUES (v_student_id, v_booking_id, p_batch_date, 'present', v_chef_id)
      ON CONFLICT DO NOTHING;

    ELSIF v_final = 'absent' THEN
      UPDATE bookings SET status = 'no_show', updated_at = now() WHERE id = v_booking_id;

      INSERT INTO attendance (student_id, batch_id, class_date, status, marked_by)
      VALUES (v_student_id, v_booking_id, p_batch_date, 'no_show', v_chef_id)
      ON CONFLICT DO NOTHING;

      SELECT COUNT(*) INTO v_no_show_count
      FROM attendance WHERE student_id = v_student_id AND status = 'no_show';

      IF v_no_show_count >= 3 THEN
        UPDATE profiles SET enrollment_status = 'locked_no_show', updated_at = now()
        WHERE id = v_student_id AND enrollment_status = 'active';

        INSERT INTO notifications (user_id, title, message, type)
        VALUES (v_student_id, 'Account Locked', 'You missed ' || v_session_label || ' and your account has been locked due to 3+ no-shows. Please contact admin to unlock your account.', 'warning');
      ELSIF v_no_show_count = 2 THEN
        INSERT INTO notifications (user_id, title, message, type)
        VALUES (v_student_id, 'Missed Session - Warning', 'You were marked No Show for ' || v_session_label || '. This is your 2nd no-show — one more will lock your account. Next step: rebook this recipe from "My Bookings".', 'warning');
      ELSE
        INSERT INTO notifications (user_id, title, message, type)
        VALUES (v_student_id, 'Missed Session', 'You were marked No Show for ' || v_session_label || '. Next step: rebook this recipe from "My Bookings" to keep your progress on track.', 'alert');
      END IF;
    END IF;
  END LOOP;

  IF p_recipe_id IS NOT NULL AND v_present_count > 0 THEN
    FOR v_ingredient IN
      SELECT ri.inventory_id, ri.quantity_per_student, i.name, i.unit
      FROM recipe_ingredients ri
      JOIN inventory i ON i.id = ri.inventory_id
      WHERE ri.recipe_id = p_recipe_id
    LOOP
      UPDATE inventory
      SET current_stock = current_stock - (v_ingredient.quantity_per_student * v_present_count),
          updated_at = now()
      WHERE id = v_ingredient.inventory_id
        AND current_stock >= (v_ingredient.quantity_per_student * v_present_count);

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Insufficient inventory: % needs % %', v_ingredient.name,
          (v_ingredient.quantity_per_student * v_present_count), v_ingredient.unit;
      END IF;

      -- One consumption line per present student, with course, recipe and class date
      INSERT INTO inventory_usage (inventory_id, quantity_used, used_by, usage_date, notes, course_id, recipe_id, student_id, booking_id)
      SELECT v_ingredient.inventory_id,
             v_ingredient.quantity_per_student,
             v_chef_id,
             p_batch_date,
             'Class completion (' || p_time_slot || ')',
             (e->>'course_id')::uuid,
             p_recipe_id,
             (e->>'student_id')::uuid,
             (e->>'booking_id')::uuid
      FROM jsonb_array_elements(v_new) e
      WHERE e->>'status' = 'present';
    END LOOP;
  END IF;

  IF v_recipe_batch_id IS NOT NULL THEN
    UPDATE recipe_batches
    SET status = 'completed',
        session_notes = COALESCE(p_session_notes, session_notes),
        session_notes_by = CASE WHEN p_session_notes IS NOT NULL THEN v_chef_id ELSE session_notes_by END,
        session_notes_at = CASE WHEN p_session_notes IS NOT NULL THEN now() ELSE session_notes_at END,
        updated_at = now()
    WHERE id = v_recipe_batch_id;
  END IF;

  RETURN jsonb_build_object('success', true, 'message', 'Batch completed successfully');
END;
$function$;

-- ============ 2. Manual recipe completion by admins ============
ALTER TABLE public.student_recipe_progress ADD COLUMN IF NOT EXISTS marked_by uuid;
COMMENT ON COLUMN public.student_recipe_progress.marked_by IS 'Admin who marked this recipe completed by hand; NULL when it came from class attendance';

CREATE OR REPLACE FUNCTION public.admin_set_recipe_completion(p_student_id uuid, p_recipe_ids uuid[], p_completed boolean)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer := 0;
BEGIN
  IF NOT (has_role(v_uid, 'admin'::app_role) OR has_role(v_uid, 'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'Only admins can change recipe completion';
  END IF;
  IF p_recipe_ids IS NULL OR array_length(p_recipe_ids, 1) IS NULL THEN
    RETURN 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_student_id) THEN
    RAISE EXCEPTION 'Student not found';
  END IF;

  IF p_completed THEN
    INSERT INTO student_recipe_progress (student_id, recipe_id, status, completed_at, marked_by)
    SELECT p_student_id, r.id, 'completed', now(), v_uid
    FROM recipes r
    WHERE r.id = ANY (p_recipe_ids)
    ON CONFLICT (student_id, recipe_id) DO UPDATE
      SET status = 'completed',
          completed_at = COALESCE(student_recipe_progress.completed_at, EXCLUDED.completed_at),
          marked_by = CASE WHEN student_recipe_progress.status = 'completed' THEN student_recipe_progress.marked_by ELSE EXCLUDED.marked_by END,
          updated_at = now();
    GET DIAGNOSTICS v_count = ROW_COUNT;
  ELSE
    UPDATE student_recipe_progress
    SET status = 'in_progress', completed_at = NULL, marked_by = NULL, updated_at = now()
    WHERE student_id = p_student_id AND recipe_id = ANY (p_recipe_ids) AND status = 'completed';
    GET DIAGNOSTICS v_count = ROW_COUNT;
  END IF;

  INSERT INTO audit_logs (user_id, action, entity_type, entity_id, new_value)
  VALUES (v_uid,
          CASE WHEN p_completed THEN 'recipes_marked_completed' ELSE 'recipes_marked_pending' END,
          'student_recipe_progress', p_student_id,
          jsonb_build_object('recipe_ids', to_jsonb(p_recipe_ids), 'count', v_count));

  RETURN v_count;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.admin_set_recipe_completion(uuid, uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_recipe_completion(uuid, uuid[], boolean) TO authenticated, service_role;

-- ============ 3. Purchase entries ============
CREATE TABLE public.purchase_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_date date NOT NULL,
  vendor_name text NOT NULL,
  inventory_id uuid REFERENCES public.inventory(id) ON DELETE SET NULL,
  item_name text NOT NULL,
  unit text NOT NULL DEFAULT '',
  quantity numeric NOT NULL CHECK (quantity > 0),
  rate numeric NOT NULL DEFAULT 0 CHECK (rate >= 0),
  total_amount numeric NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  invoice_number text,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_entries_date_idx ON public.purchase_entries (purchase_date DESC, id);
CREATE INDEX purchase_entries_inventory_idx ON public.purchase_entries (inventory_id);
GRANT SELECT ON public.purchase_entries TO authenticated;
GRANT ALL ON public.purchase_entries TO service_role;
ALTER TABLE public.purchase_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Inventory staff can view purchase entries" ON public.purchase_entries
  FOR SELECT TO authenticated
  USING (
    (select public.has_role((select auth.uid()), 'admin'::app_role))
    OR (select public.has_role((select auth.uid()), 'super_admin'::app_role))
    OR (select public.has_role((select auth.uid()), 'inventory_manager'::app_role))
    OR (select public.has_permission((select auth.uid()), 'view_inventory'))
    OR (select public.has_permission((select auth.uid()), 'manage_inventory'))
  );

CREATE OR REPLACE FUNCTION public.record_purchase_entries(p_purchase_date date, p_vendor_name text, p_items jsonb, p_invoice_number text DEFAULT NULL, p_notes text DEFAULT NULL)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_inv record;
  v_qty numeric;
  v_rate numeric;
  v_total numeric;
  v_count integer := 0;
BEGIN
  IF NOT (has_role(v_uid, 'admin'::app_role) OR has_role(v_uid, 'super_admin'::app_role)
          OR has_role(v_uid, 'inventory_manager'::app_role) OR has_permission(v_uid, 'manage_inventory')) THEN
    RAISE EXCEPTION 'You are not allowed to record purchases';
  END IF;
  IF p_purchase_date IS NULL THEN RAISE EXCEPTION 'Purchase date is required'; END IF;
  IF p_purchase_date > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Purchase date cannot be in the future'; END IF;
  IF COALESCE(btrim(p_vendor_name), '') = '' THEN RAISE EXCEPTION 'Vendor name is required'; END IF;
  IF length(p_vendor_name) > 100 THEN RAISE EXCEPTION 'Vendor name is too long'; END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one item';
  END IF;
  IF jsonb_array_length(p_items) > 200 THEN RAISE EXCEPTION 'Too many items in one entry'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item->>'quantity')::numeric;
    v_rate := COALESCE((v_item->>'rate')::numeric, 0);
    IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be more than zero'; END IF;
    IF v_rate < 0 THEN RAISE EXCEPTION 'Rate cannot be negative'; END IF;
    v_total := COALESCE((v_item->>'total_amount')::numeric, round(v_qty * v_rate, 2));
    IF v_total < 0 THEN RAISE EXCEPTION 'Total amount cannot be negative'; END IF;

    SELECT id, name, unit INTO v_inv FROM inventory WHERE id = (v_item->>'inventory_id')::uuid FOR UPDATE;
    IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Item not found in inventory'; END IF;

    INSERT INTO purchase_entries (purchase_date, vendor_name, inventory_id, item_name, unit, quantity, rate, total_amount, invoice_number, notes, created_by)
    VALUES (p_purchase_date, btrim(p_vendor_name), v_inv.id, v_inv.name, v_inv.unit, v_qty, v_rate, v_total,
            NULLIF(btrim(left(COALESCE(p_invoice_number, ''), 100)), ''), NULLIF(btrim(left(COALESCE(p_notes, ''), 500)), ''), v_uid);

    UPDATE inventory
    SET current_stock = current_stock + v_qty,
        cost_per_unit = CASE WHEN v_rate > 0 THEN v_rate ELSE cost_per_unit END,
        updated_at = now()
    WHERE id = v_inv.id;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.record_purchase_entries(date, text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_purchase_entries(date, text, jsonb, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_purchase_entry(p_entry_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_entry record;
BEGIN
  IF NOT (has_role(v_uid, 'admin'::app_role) OR has_role(v_uid, 'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'Only admins can remove a purchase entry';
  END IF;
  SELECT * INTO v_entry FROM purchase_entries WHERE id = p_entry_id FOR UPDATE;
  IF v_entry.id IS NULL THEN RAISE EXCEPTION 'Purchase entry not found'; END IF;

  IF v_entry.inventory_id IS NOT NULL THEN
    UPDATE inventory
    SET current_stock = current_stock - v_entry.quantity, updated_at = now()
    WHERE id = v_entry.inventory_id AND current_stock >= v_entry.quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This entry cannot be removed because part of that stock has already been used';
    END IF;
  END IF;

  INSERT INTO audit_logs (user_id, action, entity_type, entity_id, old_value)
  VALUES (v_uid, 'purchase_entry_removed', 'purchase_entries', p_entry_id, to_jsonb(v_entry));

  DELETE FROM purchase_entries WHERE id = p_entry_id;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.delete_purchase_entry(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_purchase_entry(uuid) TO authenticated, service_role;

-- ============ 4. Monthly requirement report ============
CREATE OR REPLACE FUNCTION public.monthly_requirement_report(p_month date, p_basis text DEFAULT 'scheduled')
 RETURNS TABLE(inventory_id uuid, item_name text, category text, unit text, required_quantity numeric, closing_stock numeric, to_purchase numeric, rate numeric, estimated_amount numeric, purchase_amount numeric)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  v_uid uuid := auth.uid();
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_prev date := (date_trunc('month', p_month) - interval '1 month')::date;
BEGIN
  IF NOT (has_role(v_uid, 'admin'::app_role) OR has_role(v_uid, 'super_admin'::app_role)
          OR has_role(v_uid, 'inventory_manager'::app_role)
          OR has_permission(v_uid, 'view_inventory') OR has_permission(v_uid, 'manage_inventory')) THEN
    RAISE EXCEPTION 'You are not allowed to view this report';
  END IF;
  IF p_basis NOT IN ('scheduled', 'last_month') THEN
    RAISE EXCEPTION 'Unknown report basis';
  END IF;

  RETURN QUERY
  WITH need AS (
    SELECT ri.inventory_id AS inv_id, SUM(ri.quantity_per_student) AS qty
    FROM bookings b
    CROSS JOIN LATERAL (
      SELECT DISTINCT rid
      FROM unnest(array_append(COALESCE(b.recipe_ids, '{}'::uuid[]), b.recipe_id)) rid
      WHERE rid IS NOT NULL
    ) r
    JOIN recipe_ingredients ri ON ri.recipe_id = r.rid
    WHERE p_basis = 'scheduled'
      AND b.booking_date >= v_start AND b.booking_date < v_end
      AND b.status IN ('confirmed', 'pending', 'attended', 'completed')
    GROUP BY ri.inventory_id
    UNION ALL
    SELECT u.inventory_id AS inv_id, SUM(u.quantity_used) AS qty
    FROM inventory_usage u
    WHERE p_basis = 'last_month'
      AND u.usage_date >= v_prev AND u.usage_date < v_start
    GROUP BY u.inventory_id
  )
  SELECT i.id, i.name, i.category, i.unit,
         n.qty,
         i.current_stock,
         GREATEST(n.qty - i.current_stock, 0),
         i.cost_per_unit,
         ROUND(n.qty * COALESCE(i.cost_per_unit, 0), 2),
         ROUND(GREATEST(n.qty - i.current_stock, 0) * COALESCE(i.cost_per_unit, 0), 2)
  FROM need n
  JOIN inventory i ON i.id = n.inv_id
  WHERE n.qty > 0
  ORDER BY i.name;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.monthly_requirement_report(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.monthly_requirement_report(date, text) TO authenticated, service_role;