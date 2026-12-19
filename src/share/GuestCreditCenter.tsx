import { useCallback, useState } from "react";
import { capabilities, type Capabilities } from "@core/platform.ts";
import { CreditCenterDialog } from "@/components/chrome/CreditCenterDialog.tsx";

// Share pages have no canvas store and must not load the private workspace.
export default function GuestCreditCenter({ onClose }: { onClose: () => void }) {
  const [service, setService] = useState<Capabilities>();
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    try {
      setService(await capabilities());
      setError(undefined);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  return (
    <CreditCenterDialog
      service={service}
      error={error}
      quality="balanced"
      refresh={refresh}
      onClose={onClose}
    />
  );
}
