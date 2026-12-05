import axios from "axios";

function resolveApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return "/api";
  }

  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : "");

  const normalized = configured.trim().replace(/\/+$/, "");
  return normalized ? `${normalized}/api` : "/api";
}

export const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 10000,
});