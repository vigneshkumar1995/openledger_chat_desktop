"use client";

/** The Team chats page: the same list as the sidebar, inside the v2 page shell (gates included). */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { V2Page } from "../v2-page";
import { RoomsSidebarSection } from "./rooms-sidebar";

export function RoomsIndex() {
  const { t } = useTranslation("agents");
  const router = useRouter();
  const [client] = useState(() => new QueryClient());
  return (
    <V2Page title={t("rooms.index.title", "Team chats")} subtitle={t("rooms.index.subtitle", "Several agents in one conversation, led by HeyOpen.")} testId="rooms-index">
      <QueryClientProvider client={client}>
        <div className="max-w-md">
          <RoomsSidebarSection onNavigate={(href) => router.push(href)} />
        </div>
      </QueryClientProvider>
    </V2Page>
  );
}
