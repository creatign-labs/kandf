import { BookOpen, Package, Users, Calendar, ChefHat, Bell, ClipboardList, Utensils } from "lucide-react";

/**
 * Single source of truth: which staff permission keys (set in Admin → Staff → Permissions)
 * open which admin pages. Used by the route guard AND the navigation, so a granted
 * permission always shows up in the staff member's portal.
 */
export const ROUTE_PERMISSIONS: { prefix: string; keys: string[]; roles?: string[] }[] = [
  { prefix: "/admin/recipes", keys: ["view_recipes", "manage_recipes"] },
  { prefix: "/admin/recipe-ingredients", keys: ["view_recipes", "manage_recipes"] },
  { prefix: "/admin/recipe-inventory", keys: ["view_recipes", "manage_recipes", "view_inventory", "manage_inventory"] },
  { prefix: "/admin/courses", keys: ["view_courses", "manage_courses"] },
  { prefix: "/admin/inventory-checklist", keys: ["view_inventory_checklist", "manage_inventory"] },
  { prefix: "/admin/daily-inventory", keys: ["generate_inventory_requirements", "manage_inventory"] },
  { prefix: "/admin/required-daily-ingredients", keys: ["view_inventory", "manage_inventory"] },
  { prefix: "/admin/ingredients-inventory", keys: ["view_inventory", "manage_inventory"] },
  { prefix: "/admin/purchase-orders", keys: ["manage_inventory"] },
  { prefix: "/admin/stock-reports", keys: ["view_inventory", "manage_inventory"] },
  { prefix: "/admin/purchase-entries", keys: ["view_inventory", "manage_inventory"], roles: ["inventory_manager"] },
  { prefix: "/admin/monthly-requirement", keys: ["view_inventory", "manage_inventory"], roles: ["inventory_manager"] },
  { prefix: "/admin/inventory", keys: ["view_inventory", "manage_inventory"] },
  { prefix: "/admin/students", keys: ["view_students"] },
  { prefix: "/admin/student-details", keys: ["view_students"] },
  { prefix: "/admin/enrollments", keys: ["manage_enrollments"] },
  { prefix: "/admin/student-payments", keys: ["view_student_payments"] },
  { prefix: "/admin/batches", keys: ["view_batches", "manage_batches"] },
  { prefix: "/admin/batch-calendar", keys: ["view_batches", "manage_batches"] },
  { prefix: "/admin/booking-recipes", keys: ["view_bookings"] },
  { prefix: "/admin/recipe-batches", keys: ["manage_recipe_batches"] },
  { prefix: "/admin/leads", keys: ["view_leads", "manage_leads"] },
  { prefix: "/admin/lead-payment", keys: ["manage_leads"] },
  { prefix: "/admin/notifications", keys: ["send_notifications"] },
  { prefix: "/admin/job-applications", keys: ["view_job_applications", "release_applications"] },
  { prefix: "/admin/attendance-management", keys: ["mark_attendance", "view_attendance_reports"] },
  { prefix: "/admin/after-class-reports", keys: ["view_attendance_reports"] },
];

export const STAFF_NAV = [
  { to: "/admin/recipes", label: "Recipes", icon: BookOpen, keys: ["view_recipes", "manage_recipes"] },
  { to: "/admin/courses", label: "Courses", icon: BookOpen, keys: ["view_courses", "manage_courses"] },
  { to: "/admin/inventory", label: "Inventory", icon: Package, keys: ["view_inventory", "manage_inventory"] },
  { to: "/admin/stock-reports", label: "Stock Reports", icon: ClipboardList, keys: ["view_inventory", "manage_inventory"] },
  { to: "/admin/purchase-entries", label: "Purchase Entry", icon: Package, keys: ["view_inventory", "manage_inventory"] },
  { to: "/admin/monthly-requirement", label: "Monthly Requirement", icon: ClipboardList, keys: ["view_inventory", "manage_inventory"] },
  { to: "/admin/inventory-checklist", label: "Checklist", icon: ClipboardList, keys: ["view_inventory_checklist"] },
  { to: "/admin/daily-inventory", label: "Daily Requirements", icon: Utensils, keys: ["generate_inventory_requirements"] },
  { to: "/admin/students", label: "Students", icon: Users, keys: ["view_students"] },
  { to: "/admin/batches", label: "Batches", icon: Calendar, keys: ["view_batches", "manage_batches"] },
  { to: "/admin/booking-recipes", label: "Recipe Assignment", icon: ChefHat, keys: ["view_bookings"] },
  { to: "/admin/leads", label: "Leads", icon: Users, keys: ["view_leads", "manage_leads"] },
  { to: "/admin/notifications", label: "Notifications", icon: Bell, keys: ["send_notifications"] },
];

export const permissionsForPath = (path: string): string[] | null => {
  const match = ROUTE_PERMISSIONS.find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));
  return match ? match.keys : null;
};

/** Roles (other than admins) that may open a page without a specific permission switch. */
export const rolesForPath = (path: string): string[] => {
  const match = ROUTE_PERMISSIONS.find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));
  return match?.roles || [];
};

export const hasAny = (granted: string[], keys: string[]) => keys.some((k) => granted.includes(k));
