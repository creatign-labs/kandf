import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Bell, MessageSquare, User, ChefHat, Menu, LogOut, Home, BookOpen, Calendar, Briefcase, ClipboardList, Users, Package, Settings, Award, FileText, LayoutDashboard, ChevronDown, CreditCard, MonitorPlay } from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useState, useEffect } from "react";
import { Sheet, SheetContent, SheetTrigger, SheetClose } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { ProfileDropdown } from "@/components/ProfileDropdown";
import { NotificationBell } from "@/components/NotificationBell";
import knfLogo from "@/assets/knf-logo.png.asset.json";
import { useUserRoles } from "@/hooks/useUserRoles";
import { STAFF_NAV, hasAny } from "@/lib/staffAccess";

interface HeaderProps {
  role?: "public" | "student" | "admin" | "chef" | "super_admin" | "vendor" | "inventory_manager";
  userName?: string;
  /** When false, the logo is displayed as a plain image with no link */
  logoLink?: boolean;
  /** When true, the public navigation menu (Home, Courses, About, Contact) is hidden */
  hideNav?: boolean;
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

type AppRole = "admin" | "student" | "chef" | "vendor";

const vendorNavItems: NavItem[] = [
  { to: "/vendor", label: "Dashboard", icon: Home, end: true },
  { to: "/vendor/applications", label: "Released Applicants", icon: Users },
  { to: "/vendor/jobs", label: "Job Listings", icon: Briefcase },
  { to: "/vendor/profile", label: "Company Profile", icon: Settings },
];

const publicNavItems: NavItem[] = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/courses", label: "Courses", icon: BookOpen },
  { to: "/about", label: "About", icon: Users },
  { to: "/contact", label: "Contact", icon: MessageSquare },
];

// Main nav items for student (shown in navbar)
const studentMainNavItems: NavItem[] = [
  { to: "/student", label: "Dashboard", icon: Home, end: true },
  { to: "/student/my-course", label: "My Course", icon: BookOpen },
  { to: "/student/my-bookings", label: "My Bookings", icon: Calendar },
  { to: "/student/online-classes", label: "Online Classes", icon: MonitorPlay },
];

// More dropdown items for student
const studentMoreNavItems: NavItem[] = [
  { to: "/student/certificates", label: "Certificates", icon: Award },
  { to: "/student/jobs", label: "Jobs", icon: Briefcase },
  { to: "/student/resume", label: "Resume", icon: FileText },
  { to: "/student/feedback", label: "Feedback", icon: MessageSquare },
  { to: "/student/course-payment", label: "Payments", icon: CreditCard },
];

// Combined for mobile menu
const studentNavItems: NavItem[] = [
  ...studentMainNavItems,
  ...studentMoreNavItems,
];

const adminNavItems = [
  { to: "/admin", label: "Dashboard", icon: Home, end: true },
  { to: "/admin/leads", label: "Leads", icon: Users },
  { to: "/admin/students", label: "Students", icon: Users },
  { to: "/admin/courses", label: "Courses", icon: BookOpen },
  { to: "/admin/batches", label: "Batches", icon: Calendar },
  { to: "/admin/booking-recipes", label: "Recipe Assignment", icon: ChefHat },
  { to: "/admin/inventory", label: "Inventory", icon: Package },
  { to: "/admin/staff", label: "Staff", icon: Users },
  { to: "/admin/notifications", label: "Notifications", icon: Bell },
];

const superAdminNavItems = [
  { to: "/admin", label: "Dashboard", icon: Home, end: true },
  { to: "/admin/leads", label: "Leads", icon: Users },
  { to: "/admin/students", label: "Students", icon: Users },
  { to: "/admin/courses", label: "Courses", icon: BookOpen },
  { to: "/admin/batches", label: "Batches", icon: Calendar },
  { to: "/admin/booking-recipes", label: "Recipe Assignment", icon: ChefHat },
  { to: "/admin/recipe-inventory", label: "Recipe Inventory", icon: BookOpen },
  { to: "/admin/ingredients-inventory", label: "Ingredients Inventory", icon: Package },
  { to: "/admin/staff", label: "Staff", icon: Users },
  { to: "/admin/notifications", label: "Notifications", icon: Bell },
];

const inventoryManagerNavItems = [
  { to: "/inventory-manager", label: "Inventory", icon: Package, end: true },
];

const chefNavItems = [
  { to: "/chef", label: "Today's Classes", icon: Home, end: true },
  { to: "/chef/schedule", label: "Schedule", icon: Calendar },
  { to: "/chef/attendance", label: "Attendance", icon: ClipboardList },
  { to: "/chef/daily-ingredients", label: "Ingredients", icon: Package },
];

export const Header = ({ role = "public", userName, logoLink = true, hideNav = false }: HeaderProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [userPrimaryRole, setUserPrimaryRole] = useState<AppRole | null>(null);

  useEffect(() => {
    // Only check auth status for public pages
    if (role === "public") {
      checkAuthStatus();
    }
  }, [role]);

  const checkAuthStatus = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setIsLoggedIn(true);
      // Fetch user's primary role
      const { data: roles } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id);
      
      if (roles && roles.length > 0) {
        // Priority: admin > chef > vendor > student
        if (roles.some(r => r.role === 'admin')) {
          setUserPrimaryRole('admin');
        } else if (roles.some(r => r.role === 'chef')) {
          setUserPrimaryRole('chef');
        } else if (roles.some(r => r.role === 'vendor')) {
          setUserPrimaryRole('vendor');
        } else {
          setUserPrimaryRole('student');
        }
      }
    }
  };

  const getDashboardPath = () => {
    if (userPrimaryRole === 'admin') return '/admin';
    if (userPrimaryRole === 'chef') return '/chef';
    if (userPrimaryRole === 'vendor') return '/vendor';
    return '/student';
  };

  const getLogoPath = () => {
    switch (role) {
      case 'admin':
      case 'super_admin': return '/admin';
      case 'chef': return '/chef';
      case 'vendor': return '/vendor';
      case 'inventory_manager': return '/inventory-manager';
      case 'student': return '/student';
      default: return isLoggedIn && userPrimaryRole ? getDashboardPath() : '/';
    }
  };

  const getNavItems = (): NavItem[] => {
    if (hideNav) return [];
    switch (role) {
      case "student": return studentMainNavItems;
      case "admin": return adminNavItems;
      case "super_admin": return superAdminNavItems;
      case "chef": return chefNavItems;
      case "vendor": return vendorNavItems;
      case "inventory_manager": return inventoryManagerNavItems;
      default: return publicNavItems;
    }
  };

  const getMobileNavItems = (): NavItem[] => {
    if (hideNav) return [];
    switch (role) {
      case "student": return studentNavItems;
      case "admin": return adminNavItems;
      case "super_admin": return superAdminNavItems;
      case "chef": return chefNavItems;
      case "vendor": return vendorNavItems;
      case "inventory_manager": return inventoryManagerNavItems;
      default: return publicNavItems;
    }
  };

  // Non-admin staff (e.g. inventory managers) see a menu built from the permissions they were given.
  const { data: access } = useUserRoles();
  const isStaffOnly = (role === "admin" || role === "super_admin" || role === "inventory_manager") && !!access && !access.isAdmin;
  const staffNav: NavItem[] = isStaffOnly && !hideNav
    ? [
        ...(access!.roles.includes("inventory_manager") ? inventoryManagerNavItems.map((i) => ({ ...i, label: "Home" })) : []),
        ...STAFF_NAV.filter((n) => hasAny(access!.permissions, n.keys)).map(({ keys: _k, ...n }) => n),
      ]
    : [];
  const navItems = isStaffOnly ? staffNav : getNavItems();
  const mobileNavItems = isStaffOnly ? staffNav : getMobileNavItems();

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
      toast({ title: "Logged out successfully" });
      navigate("/login");
    } catch (error) {
      toast({ title: "Error logging out", variant: "destructive" });
    }
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <div className="container flex h-14 md:h-16 items-center justify-between px-4 md:px-6">
        {/* Logo */}
        {logoLink ? (
          <Link to={getLogoPath()} className="flex items-center gap-2">
            <img src={knfLogo.url} alt="Knead & Frost — International School of Baking" className="h-9 md:h-11 w-auto" />
            <span className="sr-only">Knead & Frost</span>
          </Link>
        ) : (
          <div className="flex items-center gap-2 select-none">
            <img src={knfLogo.url} alt="Knead & Frost — International School of Baking" className="h-9 md:h-11 w-auto" />
            <span className="sr-only">Knead & Frost</span>
          </div>
        )}


        {/* Desktop Navigation */}
        <nav className="hidden lg:flex items-center gap-6">
          {navItems.map((item) => (
            <NavLink 
              key={item.to}
              to={item.to} 
              end={item.end}
              className="text-sm font-medium transition-colors hover:text-primary" 
              activeClassName="text-primary"
            >
              {item.label}
            </NavLink>
          ))}
          
          {/* More dropdown for student role */}
          {role === "student" && (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1 text-sm font-medium transition-colors hover:text-primary">
                More
                <ChevronDown className="h-4 w-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {studentMoreNavItems.map((item) => (
                  <DropdownMenuItem key={item.to} asChild>
                    <Link to={item.to} className="flex items-center gap-2">
                      <item.icon className="h-4 w-4" />
                      {item.label}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>

        {/* Desktop Right Side */}
        <div className="hidden md:flex items-center gap-2 md:gap-3">
          {role === "public" ? (
            isLoggedIn && userPrimaryRole ? (
              <div className="flex items-center gap-2">
                <Button size="sm" asChild>
                  <Link to={getDashboardPath()}>
                    <LayoutDashboard className="h-4 w-4 mr-2" />
                    Back to Dashboard
                  </Link>
                </Button>
                <Button size="sm" variant="outline" onClick={handleLogout}>
                  <LogOut className="h-4 w-4 mr-2" />
                  Log Out
                </Button>
              </div>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link to="/login">Log In</Link>
                </Button>
                <Button size="sm" asChild>
                  <Link to="/enquiry">Enquire Now</Link>
                </Button>
              </>
            )
          ) : (
            <>
              {role !== 'vendor' && (
                <NotificationBell role={role} />
              )}
              <ProfileDropdown role={role} />
            </>
          )}
        </div>

        {/* Mobile Menu Button */}
        <div className="flex items-center gap-2 lg:hidden">
          {role !== "public" && role !== "vendor" && (
            <NotificationBell role={role} />
          )}
          
          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Toggle menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[280px] sm:w-[320px] p-0">
              <div className="flex flex-col h-full">
                {/* Mobile Menu Header */}
                <div className="flex items-center justify-between p-4 border-b">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-6 w-6 text-primary" />
                    <span className="font-bold">Knead & Frost</span>
                  </div>
                </div>

                {/* User Info for logged in users */}
                {role !== "public" && (
                  <div className="p-4 border-b bg-muted/30">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <User className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <p className="font-medium">{userName || "User"}</p>
                        <p className="text-xs text-muted-foreground capitalize">{role} Portal</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Navigation Links */}
                <nav className="flex-1 overflow-y-auto p-4">
                  <div className="space-y-1">
                    {mobileNavItems.map((item) => (
                      <SheetClose asChild key={item.to}>
                        <Link
                          to={item.to}
                          className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                            (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to))
                              ? "bg-primary text-primary-foreground"
                              : "hover:bg-muted"
                          }`}
                        >
                          <item.icon className="h-4 w-4" />
                          {item.label}
                        </Link>
                      </SheetClose>
                    ))}
                  </div>

                  {/* Additional Links for logged in users */}
                  {role !== "public" && (
                    <div className="mt-6 pt-6 border-t space-y-1">
                      <SheetClose asChild>
                        <Link
                          to={`/${role}/profile`}
                          className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium hover:bg-muted"
                        >
                          <Settings className="h-4 w-4" />
                          Profile Settings
                        </Link>
                      </SheetClose>
                    </div>
                  )}
                </nav>

                {/* Mobile Menu Footer */}
                <div className="p-4 border-t mt-auto">
                  {role === "public" ? (
                    isLoggedIn && userPrimaryRole ? (
                      <div className="space-y-2">
                        <SheetClose asChild>
                          <Button className="w-full gap-2" asChild>
                            <Link to={getDashboardPath()}>
                              <LayoutDashboard className="h-4 w-4" />
                              Back to Dashboard
                            </Link>
                          </Button>
                        </SheetClose>
                        <Button 
                          variant="outline" 
                          className="w-full gap-2 text-destructive hover:text-destructive"
                          onClick={() => {
                            setIsOpen(false);
                            handleLogout();
                          }}
                        >
                          <LogOut className="h-4 w-4" />
                          Log Out
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <SheetClose asChild>
                          <Button variant="outline" className="w-full" asChild>
                            <Link to="/login">Log In</Link>
                          </Button>
                        </SheetClose>
                        <SheetClose asChild>
                          <Button className="w-full" asChild>
                            <Link to="/enquiry">Enquire Now</Link>
                          </Button>
                        </SheetClose>
                      </div>
                    )
                  ) : (
                    <Button 
                      variant="outline" 
                      className="w-full gap-2 text-destructive hover:text-destructive"
                      onClick={() => {
                        setIsOpen(false);
                        handleLogout();
                      }}
                    >
                      <LogOut className="h-4 w-4" />
                      Log Out
                    </Button>
                  )}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
};
