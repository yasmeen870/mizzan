import { createContext, useContext, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { MizanHome } from './MizanHome';
import { MizanAccountPage } from './components/MizanAccountPage';
import { MizanGlobalAssistant, useMizanAssistantControls } from './components/MizanGlobalAssistant';
import { MizanCommitmentsPage } from './MizanCommitmentsPage';
import { MizanJamiyyaPage } from './MizanJamiyyaPage';
import { useMizanController } from './hooks/use-mizan-controller';
import {
  Route,
  Switch,
  useLocation,
  Router as WouterRouter,
} from 'wouter';

const queryClient = new QueryClient();
type MizanController = ReturnType<typeof useMizanController>;
const MizanControllerContext = createContext<MizanController | null>(null);

function useSharedMizanController() {
  const controller = useContext(MizanControllerContext);
  if (!controller) throw new Error('Mizan routes must be rendered inside the shared controller.');
  return controller;
}

function Router() {
  const controller = useMizanController();
  return (
    <MizanControllerContext.Provider value={controller}>
      <MizanGlobalAssistant controller={controller}>
        <RoutedErrorBoundary>
          <Switch>
            <Route path="/" component={MizanRoute} />
            <Route path="/commitments" component={MizanCommitmentsRoute} />
            <Route path="/jamiyya" component={MizanJamiyyaRoute} />
            <Route path="/account" component={MizanAccountRoute} />
            <Route component={NotFound} />
          </Switch>
        </RoutedErrorBoundary>
      </MizanGlobalAssistant>
    </MizanControllerContext.Provider>
  );
}

function MizanRoute() {
  const props = useSharedMizanController();
  const assistant = useMizanAssistantControls();
  return (
    <MizanHome
      {...props}
      assistantOpen={assistant.open}
      onOpenAssistant={assistant.openAssistant}
    />
  );
}

function MizanCommitmentsRoute() {
  const props = useSharedMizanController();
  return <MizanCommitmentsPage {...props} />;
}

function MizanJamiyyaRoute() {
  const controller = useSharedMizanController();
  return <MizanJamiyyaPage
    mode={controller.mode}
    userId={controller.userId}
    onOpenAuth={controller.onOpenAuth}
    onJamiyyaSaved={controller.onJamiyyaSaved}
  />;
}

function MizanAccountRoute() {
  const controller = useSharedMizanController();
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
