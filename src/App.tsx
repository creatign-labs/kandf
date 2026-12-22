import { lazy, Suspense } from "react";
import { BakeryLoader } from "@/components/BakeryLoader";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ProtectedRoute } from "@/components/ProtectedRoute";
const Home = lazy(() => import("./pages/Home"));
const About = lazy(() => import("./pages/About"));
const Contact = lazy(() => import("./pages/Contact"));
const StudentDashboard = lazy(() => import("./pages/StudentDashboard"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const ChefDashboard = lazy(() => import("./pages/ChefDashboard"));
const Login = lazy(() => import("./pages/Login"));
const SignupDisabled = lazy(() => import("./pages/SignupDisabled"));
const Courses = lazy(() => import("./pages/Courses"));
const CourseDetail = lazy(() => import("./pages/CourseDetail"));
const Enroll = lazy(() => import("./pages/Enroll"));
const Enquiry = lazy(() => import("./pages/Enquiry"));
const Payment = lazy(() => import("./pages/Payment"));
const AdvancePayment = lazy(() => import("./pages/AdvancePayment"));
const PaymentSuccess = lazy(() => import("./pages/PaymentSuccess"));
const PublicPayment = lazy(() => import("./pages/PublicPayment"));
const MyCourse = lazy(() => import("./pages/student/MyCourse"));
const OnlineClasses = lazy(() => import("./pages/student/OnlineClasses"));
const RecipeDetail = lazy(() => import("./pages/student/RecipeDetail"));
const MyBookings = lazy(() => import("./pages/student/MyBookings"));
const Notifications = lazy(() => import("./pages/student/Notifications"));
const Feedback = lazy(() => import("./pages/student/Feedback"));
const Certificates = lazy(() => import("./pages/student/Certificates"));
const Resume = lazy(() => import("./pages/student/Resume"));
const Jobs = lazy(() => import("./pages/student/Jobs"));
const Onboarding = lazy(() => import("./pages/student/Onboarding"));
const CoursePayment = lazy(() => import("./pages/student/CoursePayment"));
const SchedulePayment = lazy(() => import("./pages/student/SchedulePayment"));
const AwaitingApproval = lazy(() => import("./pages/student/AwaitingApproval"));
const ChangePassword = lazy(() => import("./pages/student/ChangePassword"));
const AccountOnHold = lazy(() => import("./pages/student/AccountOnHold"));
const AccountRejected = lazy(() => import("./pages/student/AccountRejected"));
const Leads = lazy(() => import("./pages/admin/Leads"));
const Students = lazy(() => import("./pages/admin/Students"));
const StudentDetailsPage = lazy(() => import("./pages/admin/StudentDetails"));
const AdminCourses = lazy(() => import("./pages/admin/Courses"));
const Inventory = lazy(() => import("./pages/admin/Inventory"));
const InventoryManagerDashboard = lazy(() => import("./pages/InventoryManagerDashboard"));
const IngredientsInventory = lazy(() => import("./pages/admin/IngredientsInventory"));
const RecipeInventory = lazy(() => import("./pages/admin/RecipeInventory"));
const AdminNotifications = lazy(() => import("./pages/admin/Notifications"));
const Batches = lazy(() => import("./pages/admin/Batches"));
const Staff = lazy(() => import("./pages/admin/Staff"));

const InventoryChecklist = lazy(() => import("./pages/admin/InventoryChecklist"));
const DailyInventoryRequirements = lazy(() => import("./pages/admin/DailyInventoryRequirements"));
const RecipeIngredients = lazy(() => import("./pages/admin/RecipeIngredients"));
const AdminRecipes = lazy(() => import("./pages/admin/AdminRecipes"));
const SuperAdminManagement = lazy(() => import("./pages/admin/SuperAdminManagement"));
const SuperAdminDashboard = lazy(() => import("./pages/admin/SuperAdminDashboard"));
const ApprovalCenter = lazy(() => import("./pages/admin/ApprovalCenter"));
const Financials = lazy(() => import("./pages/admin/Financials"));
const AuditLogs = lazy(() => import("./pages/admin/AuditLogs"));
const StudentPaymentStatus = lazy(() => import("./pages/admin/StudentPaymentStatus"));
const BookingRecipeAssignment = lazy(() => import("./pages/admin/BookingRecipeAssignment"));
const RecipeBatchManagement = lazy(() => import("./pages/admin/RecipeBatchManagement"));
const AdminEnrollments = lazy(() => import("./pages/admin/Enrollments"));
const JobApplicationsReview = lazy(() => import("./pages/admin/JobApplicationsReview"));
const Attendance = lazy(() => import("./pages/chef/Attendance"));
const ChefRecipes = lazy(() => import("./pages/chef/Recipes"));
const InventoryUsage = lazy(() => import("./pages/chef/InventoryUsage"));
const DailyIngredients = lazy(() => import("./pages/chef/DailyIngredients"));
const RequiredStock = lazy(() => import("./pages/chef/RequiredStock"));
const Schedule = lazy(() => import("./pages/chef/Schedule"));
const ChefNotifications = lazy(() => import("./pages/chef/Notifications"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Profile = lazy(() => import("./pages/student/Profile"));
const VendorDashboard = lazy(() => import("./pages/vendor/VendorDashboard"));
const VendorJobs = lazy(() => import("./pages/vendor/VendorJobs"));
const JobForm = lazy(() => import("./pages/vendor/JobForm"));
const JobApplications = lazy(() => import("./pages/vendor/JobApplications"));
const ReleasedApplications = lazy(() => import("./pages/vendor/ReleasedApplications"));
const VendorProfile = lazy(() => import("./pages/vendor/VendorProfile"));
const VendorSignup = lazy(() => import("./pages/vendor/VendorSignup"));
const VendorAwaitingApproval = lazy(() => import("./pages/vendor/VendorAwaitingApproval"));
const VendorPayment = lazy(() => import("./pages/vendor/VendorPayment"));
const VendorPaymentSuccess = lazy(() => import("./pages/vendor/VendorPaymentSuccess"));
const VendorPaymentFailed = lazy(() => import("./pages/vendor/VendorPaymentFailed"));
const VendorPaymentCancelled = lazy(() => import("./pages/vendor/VendorPaymentCancelled"));
const VendorApprovals = lazy(() => import("./pages/admin/VendorApprovals"));
const PurchaseOrders = lazy(() => import("./pages/admin/PurchaseOrders"));
const BatchCalendar = lazy(() => import("./pages/admin/BatchCalendar"));
const LeadPaymentSetup = lazy(() => import("./pages/admin/LeadPaymentSetup"));
const RequiredDailyIngredients = lazy(() => import("./pages/admin/RequiredDailyIngredients"));
const AttendanceManagement = lazy(() => import("./pages/admin/AttendanceManagement"));
const EmailLogs = lazy(() => import("./pages/admin/EmailLogs"));
const AfterClassReports = lazy(() => import("./pages/admin/AfterClassReports"));
const PurchaseEntries = lazy(() => import("./pages/admin/PurchaseEntries"));
const MonthlyRequirement = lazy(() => import("./pages/admin/MonthlyRequirement"));
const StockReports = lazy(() => import("./pages/admin/StockReports"));

const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 } },
});

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Suspense fallback={<BakeryLoader fullPage />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/signup" element={<SignupDisabled />} />
          <Route path="/vendor/signup" element={<VendorSignup />} />
          <Route path="/vendor/payment" element={<VendorPayment />} />
          <Route path="/vendor/payment/success" element={<VendorPaymentSuccess />} />
          <Route path="/vendor/payment/failed" element={<VendorPaymentFailed />} />
          <Route path="/vendor/payment/cancelled" element={<VendorPaymentCancelled />} />
          <Route path="/vendor/awaiting-approval" element={<VendorAwaitingApproval />} />
          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:id" element={<CourseDetail />} />
          <Route path="/enroll/:courseId" element={<ProtectedRoute><Enroll /></ProtectedRoute>} />
          <Route path="/enquiry" element={<Enquiry />} />
          <Route path="/payment" element={<ProtectedRoute><Payment /></ProtectedRoute>} />
          <Route path="/payment/success" element={<ProtectedRoute><PaymentSuccess /></ProtectedRoute>} />
          <Route path="/advance-payment" element={<ProtectedRoute><AdvancePayment /></ProtectedRoute>} />
          <Route path="/pay/:scheduleId" element={<PublicPayment />} />
          <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
          <Route path="/student/awaiting-approval" element={<ProtectedRoute><AwaitingApproval /></ProtectedRoute>} />
          <Route path="/student/change-password" element={<ProtectedRoute><ChangePassword /></ProtectedRoute>} />
          <Route path="/student/account-hold" element={<ProtectedRoute><AccountOnHold status="on_hold" /></ProtectedRoute>} />
          <Route path="/student/account-rejected" element={<AccountRejected />} />
          
          <Route path="/student" element={<ProtectedRoute requiredRole="student"><StudentDashboard /></ProtectedRoute>} />
          <Route path="/student/my-course" element={<ProtectedRoute requiredRole="student"><MyCourse /></ProtectedRoute>} />
          <Route path="/student/online-classes" element={<ProtectedRoute requiredRole="student"><OnlineClasses /></ProtectedRoute>} />
          <Route path="/student/recipes/:id" element={<ProtectedRoute requiredRole="student"><RecipeDetail /></ProtectedRoute>} />
          <Route path="/student/my-bookings" element={<ProtectedRoute requiredRole="student"><MyBookings /></ProtectedRoute>} />
          <Route path="/student/notifications" element={<ProtectedRoute requiredRole="student"><Notifications /></ProtectedRoute>} />
          <Route path="/student/feedback" element={<ProtectedRoute requiredRole="student"><Feedback /></ProtectedRoute>} />
          <Route path="/student/certificates" element={<ProtectedRoute requiredRole="student"><Certificates /></ProtectedRoute>} />
          <Route path="/student/resume" element={<ProtectedRoute requiredRole="student"><Resume /></ProtectedRoute>} />
          <Route path="/student/jobs" element={<ProtectedRoute requiredRole="student"><Jobs /></ProtectedRoute>} />
          <Route path="/student/profile" element={<ProtectedRoute requiredRole="student"><Profile /></ProtectedRoute>} />
          <Route path="/student/course-payment" element={<ProtectedRoute requiredRole="student"><CoursePayment /></ProtectedRoute>} />
          <Route path="/payment/schedule/:id" element={<ProtectedRoute requiredRole="student"><SchedulePayment /></ProtectedRoute>} />
          
          <Route path="/admin" element={<ProtectedRoute requiredRole="admin"><AdminDashboard /></ProtectedRoute>} />
          <Route path="/admin/leads" element={<ProtectedRoute requiredRole="admin"><Leads /></ProtectedRoute>} />
          <Route path="/admin/stock-reports" element={<ProtectedRoute requiredRole="admin"><StockReports /></ProtectedRoute>} />
          <Route path="/admin/purchase-entries" element={<ProtectedRoute requiredRole="admin"><PurchaseEntries /></ProtectedRoute>} />
          <Route path="/admin/monthly-requirement" element={<ProtectedRoute requiredRole="admin"><MonthlyRequirement /></ProtectedRoute>} />
          <Route path="/admin/after-class-reports" element={<ProtectedRoute requiredRole="admin"><AfterClassReports /></ProtectedRoute>} />
          <Route path="/admin/students" element={<ProtectedRoute requiredRole="admin"><Students /></ProtectedRoute>} />

          <Route path="/admin/student-details" element={<ProtectedRoute requiredRole="admin"><StudentDetailsPage /></ProtectedRoute>} />
          <Route path="/admin/student-details/:id" element={<ProtectedRoute requiredRole="admin"><StudentDetailsPage /></ProtectedRoute>} />
          <Route path="/admin/courses" element={<ProtectedRoute requiredRole="admin"><AdminCourses /></ProtectedRoute>} />
          <Route path="/admin/inventory" element={<ProtectedRoute requiredRole="admin"><Inventory /></ProtectedRoute>} />
          <Route path="/admin/ingredients-inventory" element={<ProtectedRoute requiredRole="admin"><IngredientsInventory /></ProtectedRoute>} />
          <Route path="/admin/recipe-inventory" element={<ProtectedRoute requiredRole="admin"><RecipeInventory /></ProtectedRoute>} />
          <Route path="/admin/notifications" element={<ProtectedRoute requiredRole="admin"><AdminNotifications /></ProtectedRoute>} />
          <Route path="/admin/batches" element={<ProtectedRoute requiredRole="admin"><Batches /></ProtectedRoute>} />
          <Route path="/admin/staff" element={<ProtectedRoute requiredRole="admin"><Staff /></ProtectedRoute>} />
          
          <Route path="/admin/inventory-checklist" element={<ProtectedRoute requiredRole="admin"><InventoryChecklist /></ProtectedRoute>} />
          <Route path="/admin/daily-inventory" element={<ProtectedRoute requiredRole="admin"><DailyInventoryRequirements /></ProtectedRoute>} />
          <Route path="/admin/recipe-ingredients" element={<ProtectedRoute requiredRole="admin"><RecipeIngredients /></ProtectedRoute>} />
          <Route path="/admin/recipes" element={<ProtectedRoute requiredRole="admin"><AdminRecipes /></ProtectedRoute>} />
          <Route path="/admin/super-admins" element={<ProtectedRoute requiredRole="admin"><SuperAdminManagement /></ProtectedRoute>} />
          <Route path="/admin/profile" element={<ProtectedRoute requiredRole="admin"><Profile /></ProtectedRoute>} />
          <Route path="/admin/booking-recipes" element={<ProtectedRoute requiredRole="admin"><BookingRecipeAssignment /></ProtectedRoute>} />
          <Route path="/admin/recipe-batches" element={<ProtectedRoute requiredRole="admin"><RecipeBatchManagement /></ProtectedRoute>} />
          <Route path="/admin/enrollments" element={<ProtectedRoute requiredRole="admin"><AdminEnrollments /></ProtectedRoute>} />
          <Route path="/admin/job-applications" element={<ProtectedRoute requiredRole="admin"><JobApplicationsReview /></ProtectedRoute>} />
          <Route path="/admin/vendor-approvals" element={<ProtectedRoute requiredRole="admin"><VendorApprovals /></ProtectedRoute>} />
          <Route path="/admin/student-payments" element={<ProtectedRoute requiredRole="admin"><StudentPaymentStatus /></ProtectedRoute>} />
          <Route path="/admin/approvals" element={<ProtectedRoute requiredRole="admin"><ApprovalCenter /></ProtectedRoute>} />
          <Route path="/admin/audit-logs" element={<ProtectedRoute requiredRole="admin"><AuditLogs /></ProtectedRoute>} />
          <Route path="/admin/executive" element={<ProtectedRoute requiredRole="admin"><SuperAdminDashboard /></ProtectedRoute>} />
          <Route path="/admin/financials" element={<ProtectedRoute requiredRole="admin"><Financials /></ProtectedRoute>} />
          <Route path="/admin/purchase-orders" element={<ProtectedRoute requiredRole="admin"><PurchaseOrders /></ProtectedRoute>} />
          <Route path="/admin/batch-calendar" element={<ProtectedRoute requiredRole="admin"><BatchCalendar /></ProtectedRoute>} />
          <Route path="/admin/lead-payment/:leadId" element={<ProtectedRoute requiredRole="admin"><LeadPaymentSetup /></ProtectedRoute>} />
          <Route path="/admin/required-daily-ingredients" element={<ProtectedRoute requiredRole="admin"><RequiredDailyIngredients /></ProtectedRoute>} />
          <Route path="/admin/attendance-management" element={<ProtectedRoute requiredRole="admin"><AttendanceManagement /></ProtectedRoute>} />
          <Route path="/admin/email-logs" element={<ProtectedRoute requiredRole="admin"><EmailLogs /></ProtectedRoute>} />
          
          <Route path="/inventory-manager" element={<ProtectedRoute requiredRole="inventory_manager"><InventoryManagerDashboard /></ProtectedRoute>} />
          <Route path="/chef" element={<ProtectedRoute requiredRole="chef"><ChefDashboard /></ProtectedRoute>} />
          <Route path="/chef/schedule" element={<ProtectedRoute requiredRole="chef"><Schedule /></ProtectedRoute>} />
          <Route path="/chef/attendance" element={<ProtectedRoute requiredRole="chef"><Attendance /></ProtectedRoute>} />
          <Route path="/chef/required-stock" element={<ProtectedRoute requiredRole="chef"><RequiredStock /></ProtectedRoute>} />
          <Route path="/chef/recipes" element={<ProtectedRoute requiredRole="chef"><ChefRecipes /></ProtectedRoute>} />
          <Route path="/chef/daily-ingredients" element={<ProtectedRoute requiredRole="chef"><DailyIngredients /></ProtectedRoute>} />
          <Route path="/chef/notifications" element={<ProtectedRoute requiredRole="chef"><ChefNotifications /></ProtectedRoute>} />
          <Route path="/chef/profile" element={<ProtectedRoute requiredRole="chef"><Profile /></ProtectedRoute>} />
          <Route path="/chef/inventory-usage" element={<ProtectedRoute requiredRole="chef"><InventoryUsage /></ProtectedRoute>} />
          
          <Route path="/vendor" element={<ProtectedRoute requiredRole="vendor"><VendorDashboard /></ProtectedRoute>} />
          <Route path="/vendor/jobs" element={<ProtectedRoute requiredRole="vendor"><VendorJobs /></ProtectedRoute>} />
          <Route path="/vendor/jobs/new" element={<ProtectedRoute requiredRole="vendor"><JobForm /></ProtectedRoute>} />
          <Route path="/vendor/jobs/:id/edit" element={<ProtectedRoute requiredRole="vendor"><JobForm /></ProtectedRoute>} />
          <Route path="/vendor/jobs/:id/applications" element={<ProtectedRoute requiredRole="vendor"><JobApplications /></ProtectedRoute>} />
          <Route path="/vendor/applications" element={<ProtectedRoute requiredRole="vendor"><ReleasedApplications /></ProtectedRoute>} />
          <Route path="/vendor/profile" element={<ProtectedRoute requiredRole="vendor"><VendorProfile /></ProtectedRoute>} />
          
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
