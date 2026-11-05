CREATE POLICY "Staff with recipe permission can view recipes" ON public.recipes FOR SELECT TO authenticated
  USING (has_permission(auth.uid(),'view_recipes') OR has_permission(auth.uid(),'manage_recipes'));
CREATE POLICY "Staff with manage_recipes can manage recipes" ON public.recipes FOR ALL TO authenticated
  USING (has_permission(auth.uid(),'manage_recipes')) WITH CHECK (has_permission(auth.uid(),'manage_recipes'));
CREATE POLICY "Staff with manage_recipes can manage recipe ingredients" ON public.recipe_ingredients FOR ALL TO authenticated
  USING (has_permission(auth.uid(),'manage_recipes')) WITH CHECK (has_permission(auth.uid(),'manage_recipes'));
CREATE POLICY "Staff with manage_recipes can insert course_recipes" ON public.course_recipes FOR INSERT TO authenticated
  WITH CHECK (has_permission(auth.uid(),'manage_recipes'));
CREATE POLICY "Staff with manage_recipes can delete course_recipes" ON public.course_recipes FOR DELETE TO authenticated
  USING (has_permission(auth.uid(),'manage_recipes'));
CREATE POLICY "Staff with manage_courses can manage courses" ON public.courses FOR ALL TO authenticated
  USING (has_permission(auth.uid(),'manage_courses')) WITH CHECK (has_permission(auth.uid(),'manage_courses'));
CREATE POLICY "Staff with inventory permission can view inventory" ON public.inventory FOR SELECT TO authenticated
  USING (has_permission(auth.uid(),'view_inventory') OR has_permission(auth.uid(),'manage_inventory') OR has_permission(auth.uid(),'manage_recipes'));
CREATE POLICY "Staff with manage_inventory can manage inventory" ON public.inventory FOR ALL TO authenticated
  USING (has_permission(auth.uid(),'manage_inventory')) WITH CHECK (has_permission(auth.uid(),'manage_inventory'));
CREATE POLICY "Staff with inventory permission can view ledger" ON public.inventory_ledger FOR SELECT TO authenticated
  USING (has_permission(auth.uid(),'view_inventory') OR has_permission(auth.uid(),'manage_inventory'));
CREATE POLICY "Staff with manage_inventory can add ledger entries" ON public.inventory_ledger FOR INSERT TO authenticated
  WITH CHECK (has_permission(auth.uid(),'manage_inventory'));

CREATE OR REPLACE FUNCTION public.admin_delete_recipes(p_recipe_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_ids uuid[];
  v_count integer;
BEGIN
  IF NOT (has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'super_admin') OR has_permission(auth.uid(), 'manage_recipes')) THEN
    RAISE EXCEPTION 'You do not have permission to delete recipes' USING ERRCODE = '42501';
  END IF;
  IF p_recipe_ids IS NULL THEN SELECT array_agg(id) INTO v_ids FROM recipes; ELSE v_ids := p_recipe_ids; END IF;
  IF v_ids IS NULL OR array_length(v_ids, 1) IS NULL THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM recipe_batches WHERE recipe_id = ANY(v_ids))
     OR EXISTS (SELECT 1 FROM recipe_batch_audit_log WHERE recipe_id = ANY(v_ids)) THEN
    RAISE EXCEPTION 'Some recipes already have class sessions booked or held. Those recipes cannot be deleted because class history depends on them.' USING ERRCODE = '23503';
  END IF;
  DELETE FROM course_recipes WHERE recipe_id = ANY(v_ids);
  DELETE FROM recipe_ingredients WHERE recipe_id = ANY(v_ids);
  DELETE FROM chef_specializations WHERE recipe_id = ANY(v_ids);
  DELETE FROM student_online_recipes WHERE recipe_id = ANY(v_ids);
  DELETE FROM student_recipe_progress WHERE recipe_id = ANY(v_ids);
  UPDATE daily_inventory_requirement_items SET recipe_id = NULL WHERE recipe_id = ANY(v_ids);
  UPDATE bookings SET recipe_id = NULL, recipe_ids = array(SELECT x FROM unnest(recipe_ids) x WHERE x <> ALL(v_ids))
    WHERE recipe_id = ANY(v_ids) OR recipe_ids && v_ids;
  DELETE FROM recipes WHERE id = ANY(v_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;