import { type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { MizanHome } from './MizanHome';
import { MizanAccountPage } from './components/MizanAccountPage';
import { MizanCommitmentsPage } from './MizanCommitmentsPage';
import { useMizanController } from './hooks/use-mizan-controller';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();

function Router() {
  return (
    // Keep a shared shell (sidebar, navbar) outside the boundary so it
    // survives a page crash.
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={MizanRoute} />
        <Route path="/commitments" component={MizanCommitmentsRoute} />
        <Route path="/account" component={MizanAccountRoute} />
        <Route component={NotFound} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function MizanRoute() {
  const props = useMizanController();
  return <MizanHome {...props} />;
}

function MizanCommitmentsRoute() {
  const props = useMizanController();
  return <MizanCommitmentsPage {...props} />;
}

function MizanAccountRoute() {
  const controller = useMizanController();
  return (
    <MizanAccountPage
      mode={controller.mode}
      loading={controller.loading}
      profile={controller.profile}
      profileSaving={controller.profileSaving}
      notificationPrefs={controller.notificationPrefs}
      onUpdateProfile={controller.onUpdateProfile}
      onChangePassword={controller.onChangePassword}
      onUpdateNotifications={controller.onUpdateNotifications}
      onSignOut={controller.onSignOut}
      onOpenAuth={controller.onOpenAuth}
      onAuthSubmit={controller.onAuthSubmit}
      authPending={controller.authPending}
      authError={controller.authError}
    />
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
