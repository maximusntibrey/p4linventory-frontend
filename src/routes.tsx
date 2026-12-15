import { lazy, Suspense } from 'react';
import Box from '@mui/material/Box';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Login } from './pages/Login';
import { ChangePassword } from './pages/ChangePassword';
import { NotFound } from './pages/NotFound';
import { PublicReceiptPage } from './pages/PublicReceiptPage';
import { RequireAuth, RequirePermission } from './auth/guards';
import { AppShell } from './components/AppShell';
import { RouteBoundary } from './components/ErrorBoundary';
import { ServicesRoute } from './features/services/useServices';

// Every screen is its own chunk: the first load carries only the shell and the screen being opened.
const Home = lazy(() => import('./pages/Home').then((m) => ({ default: m.Home })));
const AuditLogsPage = lazy(() =>
  import('./features/audit/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })),
);
const CustomerDetail = lazy(() =>
  import('./features/customers/CustomerDetail').then((m) => ({ default: m.CustomerDetail })),
);
const CustomersPage = lazy(() =>
  import('./features/customers/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const AssignNew = lazy(() =>
  import('./features/dispatches/AssignNew').then((m) => ({ default: m.AssignNew })),
);
const AssignmentsPage = lazy(() =>
  import('./features/dispatches/AssignmentsPage').then((m) => ({ default: m.AssignmentsPage })),
);
const TransferNew = lazy(() =>
  import('./features/dispatches/TransferNew').then((m) => ({ default: m.TransferNew })),
);
const BranchesPage = lazy(() =>
  import('./features/branches/BranchesPage').then((m) => ({ default: m.BranchesPage })),
);
const DispatchesPage = lazy(() =>
  import('./features/dispatches/DispatchesPage').then((m) => ({ default: m.DispatchesPage })),
);
const DispatchNew = lazy(() =>
  import('./features/dispatches/DispatchNew').then((m) => ({ default: m.DispatchNew })),
);
const ImportPage = lazy(() =>
  import('./features/items/ImportPage').then((m) => ({ default: m.ImportPage })),
);
const FindPage = lazy(() =>
  import('./features/find/FindPage').then((m) => ({ default: m.FindPage })),
);
const GoodsReceipts = lazy(() =>
  import('./features/goodsReceipts/GoodsReceipts').then((m) => ({ default: m.GoodsReceipts })),
);
const AttributeManagerPage = lazy(() =>
  import('./features/categories/AttributeManagerPage').then((m) => ({
    default: m.AttributeManagerPage,
  })),
);
const CategoryManagerPage = lazy(() =>
  import('./features/categories/CategoryManagerPage').then((m) => ({
    default: m.CategoryManagerPage,
  })),
);
const ItemDetail = lazy(() =>
  import('./features/items/ItemDetail').then((m) => ({ default: m.ItemDetail })),
);
const ItemNew = lazy(() =>
  import('./features/items/ItemNew').then((m) => ({ default: m.ItemNew })),
);
const ItemsPage = lazy(() =>
  import('./features/items/ItemsPage').then((m) => ({ default: m.ItemsPage })),
);
const ReceiveDispatch = lazy(() =>
  import('./features/receiving/ReceiveDispatch').then((m) => ({ default: m.ReceiveDispatch })),
);
const WaitingPage = lazy(() =>
  import('./features/receiving/WaitingPage').then((m) => ({ default: m.WaitingPage })),
);
const PriceRequestsPage = lazy(() =>
  import('./features/priceRequests/PriceRequestsPage').then((m) => ({
    default: m.PriceRequestsPage,
  })),
);
const ReportsPage = lazy(() =>
  import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const SalesPage = lazy(() =>
  import('./features/sales/SalesPage').then((m) => ({ default: m.SalesPage })),
);
const SaleDetailPage = lazy(() =>
  import('./features/sales/SaleDetailPage').then((m) => ({ default: m.SaleDetailPage })),
);
const SellPage = lazy(() =>
  import('./features/sales/SellPage').then((m) => ({ default: m.SellPage })),
);
const ShortfallsPage = lazy(() =>
  import('./features/shortfalls/ShortfallsPage').then((m) => ({ default: m.ShortfallsPage })),
);
const UserDetail = lazy(() =>
  import('./features/users/UserDetail').then((m) => ({ default: m.UserDetail })),
);
const UserNew = lazy(() =>
  import('./features/users/UserNew').then((m) => ({ default: m.UserNew })),
);
const UsersPage = lazy(() =>
  import('./features/users/UsersPage').then((m) => ({ default: m.UsersPage })),
);
const StockPage = lazy(() =>
  import('./features/stock/StockPage').then((m) => ({ default: m.StockPage })),
);
const BranchAdjustmentsPage = lazy(() =>
  import('./features/branchAdjustments/BranchAdjustmentsPage').then((m) => ({
    default: m.BranchAdjustmentsPage,
  })),
);
const AdjustmentsPage = lazy(() =>
  import('./features/warehouse/AdjustmentsPage').then((m) => ({ default: m.AdjustmentsPage })),
);
const NotificationsPage = lazy(() =>
  import('./features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const ServicesOverview = lazy(() =>
  import('./features/services/ServicesOverview').then((m) => ({ default: m.ServicesOverview })),
);
const ServiceCustomersPage = lazy(() =>
  import('./features/services/ServiceCustomersPage').then((m) => ({
    default: m.ServiceCustomersPage,
  })),
);
const NewJobWizard = lazy(() =>
  import('./features/services/NewJobWizard').then((m) => ({ default: m.NewJobWizard })),
);
const JobDetail = lazy(() =>
  import('./features/services/JobDetail').then((m) => ({ default: m.JobDetail })),
);
const OnlineCataloguePage = lazy(() =>
  import('./features/shopCatalogue/OnlineCataloguePage').then((m) => ({
    default: m.OnlineCataloguePage,
  })),
);
const OnlineItemEditor = lazy(() =>
  import('./features/shopCatalogue/OnlineItemEditor').then((m) => ({
    default: m.OnlineItemEditor,
  })),
);
const ApiKeysPage = lazy(() =>
  import('./features/shopCatalogue/ApiKeysPage').then((m) => ({ default: m.ApiKeysPage })),
);
const StoreContentPage = lazy(() =>
  import('./features/store/StoreContentPage').then((m) => ({ default: m.StoreContentPage })),
);
const BlockEditor = lazy(() =>
  import('./features/store/BlockEditor').then((m) => ({ default: m.BlockEditor })),
);
const WarehousePage = lazy(() =>
  import('./features/warehouse/WarehousePage').then((m) => ({ default: m.WarehousePage })),
);

export function AppRoutes() {
  return (
    <Suspense
      fallback={
        <Box role="status" sx={{ p: 2 }}>
          Loading…
        </Box>
      }
    >
      <Routes>
        <Route
          path="/login"
          element={
            <RouteBoundary>
              <Login />
            </RouteBoundary>
          }
        />
        {/* The receipt a customer opens from a shared link: outside the login and the shell. */}
        <Route
          path="/r/:token"
          element={
            <RouteBoundary>
              <PublicReceiptPage />
            </RouteBoundary>
          }
        />
        <Route element={<RequireAuth pending />}>
          <Route
            path="/password-change"
            element={
              <RouteBoundary>
                <ChangePassword forced />
              </RouteBoundary>
            }
          />
        </Route>
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route
              index
              element={
                <Suspense fallback={<p role="status">Loading…</p>}>
                  <Home />
                </Suspense>
              }
            />
            <Route path="account/password" element={<ChangePassword />} />
            <Route
              path="warehouse"
              element={
                <RequirePermission permission="stock.view">
                  <WarehousePage />
                </RequirePermission>
              }
            />
            <Route
              path="audit-logs"
              element={
                <RequirePermission permission="activity.view">
                  <AuditLogsPage />
                </RequirePermission>
              }
            />
            {/* Addresses the server's menu uses, or older ones: they land on the one real screen. */}
            <Route path="sell/sales" element={<Navigate to="/sales" replace />} />
            <Route path="receive-stock" element={<Navigate to="/goods-receipts" replace />} />
            <Route path="dispatch" element={<Navigate to="/dispatches" replace />} />
            <Route path="activity" element={<Navigate to="/audit-logs" replace />} />
            <Route
              path="shortfalls"
              element={
                <RequirePermission permission="shortfalls.resolve">
                  <ShortfallsPage />
                </RequirePermission>
              }
            />
            <Route
              path="sell"
              element={
                <RequirePermission permission="sales.record">
                  <SellPage />
                </RequirePermission>
              }
            />
            <Route
              path="reports"
              element={
                <RequirePermission permission={['reports.sales', 'reports.stock']}>
                  <ReportsPage />
                </RequirePermission>
              }
            />
            <Route
              path="price-requests"
              element={
                <RequirePermission permission="price_requests.view">
                  <PriceRequestsPage />
                </RequirePermission>
              }
            />
            <Route
              path="sales/:id"
              element={
                <RequirePermission permission="sales.record">
                  <SaleDetailPage />
                </RequirePermission>
              }
            />
            <Route
              path="sales"
              element={
                <RequirePermission permission="sales.record">
                  <SalesPage />
                </RequirePermission>
              }
            />
            <Route
              path="items/import"
              element={
                <RequirePermission permission="items.import">
                  <ImportPage />
                </RequirePermission>
              }
            />
            <Route
              path="find"
              element={
                <RequirePermission permission="find.use">
                  <FindPage />
                </RequirePermission>
              }
            />
            <Route path="goods-receipts" element={<GoodsReceipts />} />
            <Route
              path="dispatches"
              element={
                <RequirePermission permission="dispatches.view">
                  <DispatchesPage />
                </RequirePermission>
              }
            />
            <Route
              path="dispatches/new"
              element={
                <RequirePermission permission="dispatches.create">
                  <DispatchNew />
                </RequirePermission>
              }
            />
            <Route
              path="assignments"
              element={
                <RequirePermission permission="dispatches.view">
                  <AssignmentsPage />
                </RequirePermission>
              }
            />
            <Route
              path="assignments/new"
              element={
                <RequirePermission permission="dispatches.create">
                  <AssignNew />
                </RequirePermission>
              }
            />
            <Route
              path="adjustments"
              element={
                <RequirePermission permission="warehouse.adjust">
                  <AdjustmentsPage />
                </RequirePermission>
              }
            />
            <Route
              path="branch-adjustments"
              element={
                <RequirePermission permission={['adjustments.request', 'adjustments.approve']}>
                  <BranchAdjustmentsPage />
                </RequirePermission>
              }
            />
            <Route
              path="transfers/new"
              element={
                <RequirePermission permission="transfers.branch_to_branch">
                  <TransferNew />
                </RequirePermission>
              }
            />
            <Route
              path="customers"
              element={
                <RequirePermission permission="customers.view">
                  <CustomersPage />
                </RequirePermission>
              }
            />
            <Route
              path="customers/:id"
              element={
                <RequirePermission permission="customers.view">
                  <CustomerDetail />
                </RequirePermission>
              }
            />
            <Route
              path="notifications"
              element={
                <RequirePermission permission="notifications.view">
                  <NotificationsPage />
                </RequirePermission>
              }
            />
            {/* Store content (CR17, FST5.1): the server's shop.content.manage action opens it, never a role name. */}
            <Route
              path="store"
              element={
                <RequirePermission permission="shop.content.manage">
                  <StoreContentPage />
                </RequirePermission>
              }
            />
            <Route
              path="store/blocks/:id"
              element={
                <RequirePermission permission="shop.content.manage">
                  <BlockEditor />
                </RequirePermission>
              }
            />
            {/* Online catalogue and API keys (CR19, FST6.1): opened by the server's shop.catalogue.publish and shop.settings.manage actions. */}
            <Route
              path="online-catalogue"
              element={
                <RequirePermission permission="shop.catalogue.publish">
                  <OnlineCataloguePage />
                </RequirePermission>
              }
            />
            <Route
              path="online-catalogue/:id"
              element={
                <RequirePermission permission="shop.catalogue.publish">
                  <OnlineItemEditor />
                </RequirePermission>
              }
            />
            <Route
              path="api-keys"
              element={
                <RequirePermission permission="shop.settings.manage">
                  <ApiKeysPage />
                </RequirePermission>
              }
            />
            {/* Services (CR16): behind the SERVICES_ENABLED flag the settings endpoint reports; flag off is a not-found page. */}
            <Route
              path="services"
              element={
                <ServicesRoute>
                  <ServicesOverview />
                </ServicesRoute>
              }
            />
            <Route
              path="services/customers"
              element={
                <ServicesRoute>
                  <ServiceCustomersPage />
                </ServicesRoute>
              }
            />
            <Route
              path="services/jobs/new"
              element={
                <ServicesRoute permission="services.manage">
                  <NewJobWizard />
                </ServicesRoute>
              }
            />
            <Route
              path="services/jobs/:id"
              element={
                <ServicesRoute>
                  <JobDetail />
                </ServicesRoute>
              }
            />
            <Route
              path="receive"
              element={
                <RequirePermission permission="dispatches.waiting">
                  <WaitingPage />
                </RequirePermission>
              }
            />
            <Route
              path="receive/:id"
              element={
                <RequirePermission permission="dispatches.waiting">
                  <ReceiveDispatch />
                </RequirePermission>
              }
            />
            <Route
              path="items"
              element={
                <RequirePermission permission="items.view">
                  <ItemsPage />
                </RequirePermission>
              }
            />
            <Route
              path="items/new"
              element={
                <RequirePermission permission="items.manage">
                  <ItemNew />
                </RequirePermission>
              }
            />
            <Route
              path="items/:id"
              element={
                <RequirePermission permission="items.view">
                  <ItemDetail />
                </RequirePermission>
              }
            />
            <Route
              path="stock"
              element={
                <RequirePermission permission="stock.view">
                  <StockPage />
                </RequirePermission>
              }
            />
            <Route
              path="branches"
              element={
                <RequirePermission permission="branches.view">
                  <BranchesPage />
                </RequirePermission>
              }
            />
            <Route
              path="categories"
              element={
                <RequirePermission permission="items.manage">
                  <CategoryManagerPage />
                </RequirePermission>
              }
            />
            <Route
              path="categories/:id/attributes"
              element={
                <RequirePermission permission="items.manage">
                  <AttributeManagerPage />
                </RequirePermission>
              }
            />
            <Route
              path="users"
              element={
                <RequirePermission permission="users.view">
                  <UsersPage />
                </RequirePermission>
              }
            />
            <Route
              path="users/new"
              element={
                <RequirePermission permission="users.manage">
                  <UserNew />
                </RequirePermission>
              }
            />
            <Route
              path="users/:id"
              element={
                <RequirePermission permission="users.view">
                  <UserDetail />
                </RequirePermission>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
