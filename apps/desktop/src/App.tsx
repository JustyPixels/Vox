import { useEffect } from "react";

import { AppShell } from "./components/layout/AppShell";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { LoadingState, VoxTooltipProvider } from "./components/ui";
import { useAuthStore } from "./stores/authStore";

export function App() {
  const { bootstrapped, wizardCompleted, previewBypass, bootstrap } = useAuthStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <VoxTooltipProvider>
      {!bootstrapped ? (
        <div className="h-screen w-screen flex items-center justify-center bg-[var(--vox-bg-canvas)]">
          <LoadingState label="Initializing Vox..." />
        </div>
      ) : !wizardCompleted && !previewBypass ? (
        <OnboardingWizard />
      ) : (
        <AppShell />
      )}
    </VoxTooltipProvider>
  );
}

export default App;
