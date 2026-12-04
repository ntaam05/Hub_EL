import { notFound } from "next/navigation";
import { isAdaptiveEnabled } from "@/lib/adaptive";
import { InsightsView } from "@/components/adaptive/insights-view";

export const dynamic = "force-dynamic";

export const metadata = { title: "Phân tích học tập | Hub-EL" };

export default function InsightsPage() {
  if (!isAdaptiveEnabled()) notFound();
  return <InsightsView />;
}
