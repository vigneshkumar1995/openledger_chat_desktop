/**
 * Studio / node-server Axios client (proxyllm APIs). Signed-in calls go
 * through /api/upstream/studio, which adds `Bearer <token>` server-side
 * (lib/auth/upstream-client.js).
 */

import axios from "axios";
import { withReaderLanguage } from "@/lib/i18n/translate";
import { routeThroughSession } from "./upstream-client";

const nodeServerAxios = axios.create({
  baseURL: process.env.NEXT_PUBLIC_AI_STUDIO_NODE_SERVER_URL,
});

nodeServerAxios.interceptors.request.use(
  (config) => {
    // `skipAuth: true` keeps the call anonymous (public endpoints a stale
    // session must not break, e.g. listFeed's 401 retry).
    return withReaderLanguage(routeThroughSession("studio", config));
  },
  (error) => Promise.reject(error),
);

export default nodeServerAxios;
