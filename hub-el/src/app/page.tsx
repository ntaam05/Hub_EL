import { redirect } from "next/navigation";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  if (params?.error === "banned") {
    redirect("/dashboard?error=banned");
  }
  redirect("/dashboard");
}
