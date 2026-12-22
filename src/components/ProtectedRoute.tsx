import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { BakeryLoader } from './BakeryLoader';
import { permissionsForPath, rolesForPath } from '@/lib/staffAccess';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: 'admin' | 'chef' | 'student' | 'super_admin' | 'vendor' | 'inventory_manager';
}

export const ProtectedRoute = ({ children, requiredRole }: ProtectedRouteProps) => {
  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [accountStatus, setAccountStatus] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    checkAuth();
  }, [requiredRole]);

  const checkAuth = async () => {
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      
      if (error || !session) {
        navigate('/login');
        return;
      }

      // Fetch profile for status checks
      const { data: profile } = await supabase
        .from('profiles')
        .select('enrollment_status, must_change_password')
        .eq('id', session.user.id)
        .single();

      if (profile) {
        setAccountStatus(profile.enrollment_status);
        setMustChangePassword(profile.must_change_password || false);

        // Handle enrollment status redirects for students - STATE-BASED ROUTING
        if (requiredRole === 'student') {
          // Handle on_hold status
          if (profile.enrollment_status === 'on_hold') {
            navigate('/student/account-hold');
            return;
          }

          // Handle cancelled status (previously rejected)
          if (profile.enrollment_status === 'cancelled') {
            navigate('/student/account-rejected');
            return;
          }

          // Handle enrolled status (not yet activated) - redirect to awaiting approval
          if (profile.enrollment_status === 'enrolled') {
            navigate('/student/awaiting-approval');
            return;
          }

          // Handle locked states - allow login but restrict features (handled at component level)
          // locked_no_show: 3+ no-shows, locked_course_expired: course ended, locked_admin: manual lock
          // These students can view dashboard/course data but cannot book, apply for jobs, etc.
          
          // For active, completed, and locked students - allow access to dashboard
          // Feature restrictions are enforced at component level
        }

        // Handle vendor approval status
        if (requiredRole === 'vendor') {
          // Check vendor profile approval status
          const { data: vendorProfile } = await supabase
            .from('vendor_profiles')
            .select('approval_status, is_active')
            .eq('user_id', session.user.id)
            .single();

          if (!vendorProfile || vendorProfile.approval_status !== 'approved' || vendorProfile.is_active !== true) {
            navigate('/vendor/awaiting-approval');
            return;
          }
        }
      }

      if (requiredRole) {
        // Check if user has the required role or is super_admin (super_admin has access to admin routes)
        type AppRole = 'admin' | 'chef' | 'student' | 'super_admin' | 'vendor' | 'inventory_manager';
        const rolesToCheck: AppRole[] = requiredRole === 'admin' 
          ? ['admin', 'super_admin'] 
          : [requiredRole as AppRole];
        
        const { data: roles, error: roleError } = await supabase
          .from('user_roles')
          .select('role')
          .eq('user_id', session.user.id)
          .in('role', rolesToCheck);
        
        // Staff (e.g. inventory managers) may open specific admin pages when the
        // matching permission is switched on in Staff → Permissions.
        let permitted = false;
        if (requiredRole === 'admin' && (!roles || roles.length === 0)) {
          const keys = permissionsForPath(window.location.pathname);
          if (keys) {
            const { data: perms } = await supabase
              .from('staff_permissions')
              .select('permission_key')
              .eq('user_id', session.user.id)
              .eq('is_enabled', true)
              .in('permission_key', keys);
            permitted = !!perms && perms.length > 0;
          }
          const extraRoles = rolesForPath(window.location.pathname);
          if (!permitted && extraRoles.length > 0) {
            const { data: extra } = await supabase
              .from('user_roles')
              .select('role')
              .eq('user_id', session.user.id)
              .in('role', extraRoles as AppRole[]);
            permitted = !!extra && extra.length > 0;
          }
        }

        if (!permitted && (roleError || !roles || roles.length === 0)) {
          if (requiredRole === 'vendor') {
            const { data: vendorProfile } = await supabase
              .from('vendor_profiles')
              .select('approval_status, is_active')
              .eq('user_id', session.user.id)
              .maybeSingle();

            if (vendorProfile?.approval_status === 'approved' && vendorProfile?.is_active === true) {
              navigate('/vendor/awaiting-approval');
              return;
            }
          }

          // Redirect based on what roles they DO have
          const { data: userRoles } = await supabase
            .from('user_roles')
            .select('role')
            .eq('user_id', session.user.id);
          
          if (userRoles && userRoles.length > 0) {
            const firstRole = userRoles[0].role;
            // Map super_admin to admin route
            const route = firstRole === 'super_admin' ? 'admin' : firstRole === 'inventory_manager' ? 'inventory-manager' : firstRole;
            navigate(`/${route}`);
          } else {
            navigate('/');
          }
          return;
        }
      }

      setAuthorized(true);
    } catch (err) {
      console.error('Auth check error:', err);
      navigate('/login');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return <BakeryLoader fullPage />;
  }

  if (!authorized) return null;
  
  return <>{children}</>;
};
