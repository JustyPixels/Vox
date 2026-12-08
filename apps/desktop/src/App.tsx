import { useEffect } from "react";

import { AuthScreen } from "./components/auth/AuthScreen";
import { AppShell } from "./components/layout/AppShell";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { LoadingState, VoxTooltipProvider } from "./components/ui";
import { useAuthStore } from "./stores/authStore";

export function App() {
  const { bootstrapped, wizardCompleted, previewBypass, user, bootstrap } = useAuthStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  const renderScreen = () => {
    if (!bootstrapped) {
      return (
        <div className="h-screen w-screen flex items-center justify-center bg-[var(--vox-bg-canvas)]">
          <LoadingState label="Initializing Vox..." />
        </div>
      );
    }
    if (user && wizardCompleted) {
      return <AppShell />;
    }
    if (user && !wizardCompleted) {
      return <OnboardingWizard />;
    }
    if (previewBypass) {
      return <AppShell />;
    }
    if (wizardCompleted) {
      return <AuthScreen />;
    }
    return <OnboardingWizard />;
  };

  return <VoxTooltipProvider>{renderScreen()}</VoxTooltipProvider>;
}

export default App;
