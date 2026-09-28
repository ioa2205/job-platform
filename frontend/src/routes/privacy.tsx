import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/features/landing/LegalPage";

export const Route = createFileRoute("/privacy")({
  component: () => <LegalPage doc="privacy" />,
});
