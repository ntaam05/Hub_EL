import React from "react";
import AdminLayoutShell from "./AdminLayoutShell";
import { requireAdminPage } from "@/lib/auth-guard";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAdminPage();
  return <AdminLayoutShell>{children}</AdminLayoutShell>;
}
