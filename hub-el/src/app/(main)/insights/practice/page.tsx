import { notFound } from "next/navigation";
import { isAdaptiveEnabled } from "@/lib/adaptive";
import { PracticeView } from "@/components/adaptive/practice-view";

export const dynamic = "force-dynamic";

export const metadata = { title: "Luyện điểm yếu | Hub-EL" };

export default async function PracticePage({ searchParams }: { searchParams: Promise<{ topics?: string | string[] }> }) {
  if (!isAdaptiveEnabled()) notFound();
  const { topics } = await searchParams;
  const raw = Array.isArray(topics) ? topics.join(",") : topics ?? "";
  const topicIds = [...new Set(raw.split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 5);
  return <PracticeView topicIds={topicIds} />;
}
