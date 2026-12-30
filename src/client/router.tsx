import { createBrowserRouter, Navigate } from "react-router";
import { SubmitterOnly, RequireViewer, Root, Shell, UnexpectedError } from "./layout";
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
      // הכתובת הישנה של כניסת מנהל
      { path: "/login/admin", element: <Navigate to="/login" replace /> },
      { path: "/register", element: <RegisterPage /> },
      {
        element: <Shell />,
        children: [
          { path: "/", element: <SubmitterOnly otherwise="/manage"><HomePage /></SubmitterOnly> },
          { path: "/requests", element: <SubmitterOnly otherwise="/manage/requests"><MyRequestsPage /></SubmitterOnly> },
          { path: "/requests/new", element: <SubmitterOnly otherwise="/manage"><NewRequestPage /></SubmitterOnly> },
          { path: "/requests/:id", element: <RequestDetailPage /> },
          { path: "/requests/:id/edit", element: <EditRequestPage /> },
          { path: "/account", element: <AccountPage /> },
          { path: "/account/password", element: <ChangePasswordPage /> },
          { path: "/install", element: <InstallPage /> },
          {
            element: <RequireViewer />,
            children: [
              { path: "/manage", element: <DashboardPage /> },
              { path: "/manage/requests", element: <ManagedRequestsPage /> },
              { path: "/manage/members", element: <MembersPage /> },
              { path: "/manage/members/:id", element: <MemberHistoryPage /> },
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
