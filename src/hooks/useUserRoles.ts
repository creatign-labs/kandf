import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useUserRoles() {
  return useQuery({
    queryKey: ["current-user-roles"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return { roles: [] as string[], permissions: [] as string[], isSuperAdmin: false, isAdmin: false, can: (_k: string) => false };
      const [{ data }, { data: perms }] = await Promise.all([
        supabase.from("user_roles").select("role").eq("user_id", user.id),
        supabase.from("staff_permissions").select("permission_key").eq("user_id", user.id).eq("is_enabled", true),
      ]);
      const roles = (data || []).map((r: { role: string }) => r.role);
      const permissions = (perms || []).map((p: { permission_key: string }) => p.permission_key);
      const isAdmin = roles.includes("admin") || roles.includes("super_admin");
      return {
        roles,
        permissions,
        isSuperAdmin: roles.includes("super_admin"),
        isAdmin,
        /** Admins can do everything; other staff need the permission switched on. */
        can: (key: string) => isAdmin || permissions.includes(key),
      };
    },
    staleTime: 60_000,
  });
}
