import { AuthGate } from "@/components/auth-gate";
import { DemoBanner } from "@/components/demo-banner";
import { Shell } from "@/components/shell";
import { SosProvider } from "@/components/sos-context";

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DemoBanner />
      <AuthGate>
        <SosProvider>
          <Shell>{children}</Shell>
        </SosProvider>
      </AuthGate>
    </>
  );
}
