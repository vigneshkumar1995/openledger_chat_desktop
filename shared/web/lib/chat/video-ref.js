/**
 * The data part carrying a generated video's DURABLE gateway id.
 *
 * The route streams `type: "data-video-ref"`; assistant-ui normalises
 * that into a part of type `"data"` whose `name` is the suffix — so the
 * transport type and the part name are deliberately different strings.
 * Shared by the producer (app/api/chat/route.js) and the consumer
 * (toShareable in chat-runtime-provider.jsx), which is why it lives here
 * rather than being spelled out twice.
 *
 * It renders nothing: the video is already on screen via its file part.
 * This exists only so the id survives into a share link, since the
 * playback URL (/api/media/<id>) expires after an hour.
 */
export const VIDEO_REF_PART = "video-ref";
