/**
 * Auth API wrappers — SIWE nonce/login + /users/me + proxyllm keys
 */

import baseAxios from "./base-axios";
import nodeServerAxios from "./node-server-axios";

export const nonceApi = () => baseAxios.get("/auth/nonce");
export const loginDataApi = (data) => baseAxios.post("/auth/login", data);
export const getUserInfo = () => baseAxios.get("/users/me");

/**
 * Username + password login.
 *
 * @param {{ username: string, password: string }} data credentials the
 *   USER TYPED — there are no credentials in this file and there must
 *   never be any.
 * -> { status, data: { studio_auth, token }, timestamp }
 */
export const guestLoginApi = (data) => baseAxios.post("/auth/guest-login", data);

/** LiteLLM / proxy API key for the signed-in user (studio pattern). */
export const getUserKey = () => nodeServerAxios.get("/proxyllm/keys/fetch");

/**
 * Per-model credit usage for a date range.
 *
 * Auth is the session's, added by nodeServerAxios's request
 * interceptor — there is no token in this file and there must never be
 * one. Dates are ISO `YYYY-MM-DD`.
 */
export const getModelUsageReport = (startDate, endDate) =>
  nodeServerAxios.get(
    `/proxyllm/model-usage-report?startDate=${encodeURIComponent(startDate)}` +
      `&endDate=${encodeURIComponent(endDate)}`,
  );

/* --- conversations (signed-in chat history) ---------------------- *
 * Server-side history for authenticated users. Guests keep using the
 * localStorage store — see lib/chat/conversation-repository.js.
 *
 * Conversation CONTENT is not written by us: each completion is tagged
 * with `litellm_session_id`, and the gateway's spend logs are then read
 * back per conversation. There is deliberately no "save messages" call.  */

/** @param {{ name: string, adapter_uuid: string }} payload -> 201 { conversation_id, … } */
export const createConversation = (payload) =>
  nodeServerAxios.post("/proxyllm/conversations", payload);

/** Paginated history list -> { data: [...], pagination: {...} } */
export const listConversations = (page = 1) =>
  nodeServerAxios.get(`/proxyllm/conversations?page=${page}`);

/** One conversation's turns, reconstructed from gateway spend logs. */
export const getConversationLogs = (id) =>
  nodeServerAxios.get(`/proxyllm/spendlogs?conversationId=${id}`);

export const deleteConversation = (id) =>
  nodeServerAxios.delete(`/proxyllm/conversations/${id}`);
