"use client";
/**
 * Lets openLoginModal() (lib/auth/login-modal.js) reach the sign-in page
 * with the App Router's own navigation rather than a full page load, so
 * the Redux session and every in-memory store survive the trip.
 * Mounted once, where the sign-in popup used to be (reown-provider.jsx).
 */
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { registerLoginNavigator } from "@/lib/auth/login-modal";

export function LoginNavigator() {
  const router = useRouter();
  useEffect(() => registerLoginNavigator((href) => router.push(href)), [router]);
  return null;
}
