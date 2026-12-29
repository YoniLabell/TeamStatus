import { createBrowserRouter, Navigate } from "react-router";
import { RequireRole, Root, Shell, UnexpectedError } from "./layout";
import { AccountPage } from "./pages/account";
import { DepartmentsPage, UsersPage } from "./pages/admin";
import { CalendarPage } from "./pages/calendar";
import { MemberHistoryPage } from "./pages/history";
import { InstallPage } from "./pages/install";
import { LoginPage, ChangePasswordPage } from "./pages/login";
import { DashboardPage, ManagedRequestsPage, MembersPage } from "./pages/manage";
import { NotFoundPage } from "./pages/not-found";
import { RequestDetailPage } from "./pages/request-detail";
import { RegisterPage } from "./pages/register";
import { EditRequestPage, NewRequestPage } from "./pages/request-form";
import { HomePage, MyRequestsPage } from "./pages/requests";

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <UnexpectedError />,
    children: [
      { path: "/login", element: <LoginPage /> },
      { path: "/login/admin", element: <LoginPage admin /> },
      { path: "/register", element: <RegisterPage /> },
      {
        element: <Shell />,
        children: [
          { path: "/", element: <HomePage /> },
          { path: "/requests", element: <MyRequestsPage /> },
          { path: "/requests/new", element: <NewRequestPage /> },
          { path: "/requests/:id", element: <RequestDetailPage /> },
          { path: "/requests/:id/edit", element: <EditRequestPage /> },
          { path: "/account", element: <AccountPage /> },
          { path: "/account/password", element: <ChangePasswordPage /> },
          { path: "/install", element: <InstallPage /> },
          {
            element: <RequireRole need="manager" />,
            children: [
              { path: "/manage", element: <DashboardPage /> },
              { path: "/manage/requests", element: <ManagedRequestsPage /> },
              { path: "/manage/members", element: <MembersPage /> },
              { path: "/manage/members/:id", element: <MemberHistoryPage /> },
            ],
          },
          {
            element: <RequireRole need="admin" />,
            children: [
              { path: "/admin", element: <Navigate to="/admin/calendar" replace /> },
              { path: "/admin/calendar", element: <CalendarPage /> },
              { path: "/admin/users", element: <UsersPage /> },
              { path: "/admin/departments", element: <DepartmentsPage /> },
            ],
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
