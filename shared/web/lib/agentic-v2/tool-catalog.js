/**
 * What Agentic Chat can do, in six plain groups, for the home screen's
 * category tiles and the All tools page (/agentic-chat/tools).
 *
 * Each tool does ONE of:
 *   - `prompt`: fills the message box (its first [placeholder] is selected);
 *     `attach` ("photo" | "file") also opens the file picker, and
 *     `assistant` starts the chat with a built-in assistant;
 *   - `href`: opens another Agentic Chat page;
 *   - `action`: opens Settings at that tab or switches mode on the chat screen
 *     ("memory" | "privacy" | "usage" | "temporary" | "voice").
 * Nothing here runs anything by itself: the user still reads and sends.
 * `icon` is a lucide-react icon name, mapped in components/agentic-v2/tool-icons.jsx.
 */

import { AGENTIC_CHAT_PATH, LIBRARY_PATH } from "@/lib/agentic-chat/constants";
import { msg } from "@/lib/i18n/msg";
import { lazyText } from "./lazy-text";
import { ASSISTANTS_ENABLED, PROJECTS_ENABLED, VOICE_MODE_ENABLED } from "./chat-features";

export const TOOL_GROUPS = [
  lazyText({
    id: "ask",
    name: msg("agents:lib.toolCatalog.groups.ask.name", "Ask and research"),
    blurb: msg("agents:lib.toolCatalog.groups.ask.blurb", "Answers with sources"),
    icon: "Search",
    tools: [
      lazyText({ id: "web-search", title: msg("agents:lib.toolCatalog.tools.webSearch.title", "Web search"), blurb: msg("agents:lib.toolCatalog.tools.webSearch.blurb", "Fresh answers with links"), icon: "Search", prompt: msg("agents:lib.toolCatalog.tools.webSearch.prompt", "Search the web for [what you want to know]") }),
      lazyText({ id: "deep-research", title: msg("agents:lib.toolCatalog.tools.deepResearch.title", "Deep research"), blurb: msg("agents:lib.toolCatalog.tools.deepResearch.blurb", "A full report from many sources"), icon: "Telescope", prompt: msg("agents:lib.toolCatalog.tools.deepResearch.prompt", "Research [topic] in depth and write a report with sources."), deep: true }),
      lazyText({ id: "read-link", title: msg("agents:lib.toolCatalog.tools.readLink.title", "Read a link"), blurb: msg("agents:lib.toolCatalog.tools.readLink.blurb", "Summarise or ask about a page"), icon: "Link", prompt: msg("agents:lib.toolCatalog.tools.readLink.prompt", "Summarise this page: [paste a link]") }),
      lazyText({ id: "youtube", title: msg("agents:lib.toolCatalog.tools.youtube.title", "YouTube summary"), blurb: msg("agents:lib.toolCatalog.tools.youtube.blurb", "Key points from a video link"), icon: "TvMinimalPlay", prompt: msg("agents:lib.toolCatalog.tools.youtube.prompt", "Summarise this YouTube video: [paste a link]") }),
      lazyText({ id: "compare", title: msg("agents:lib.toolCatalog.tools.compare.title", "Compare options"), blurb: msg("agents:lib.toolCatalog.tools.compare.blurb", "Side by side, with a pick"), icon: "Columns2", prompt: msg("agents:lib.toolCatalog.tools.compare.prompt", "Compare [option A] and [option B] for [what you need] in a table, then recommend one.") }),
      lazyText({ id: "maths", title: msg("agents:lib.toolCatalog.tools.maths.title", "Maths and numbers"), blurb: msg("agents:lib.toolCatalog.tools.maths.blurb", "Exact sums, units and money"), icon: "Calculator", prompt: msg("agents:lib.toolCatalog.tools.maths.prompt", "Work out [your calculation]") }),
      lazyText({ id: "chart", title: msg("agents:lib.toolCatalog.tools.chart.title", "Charts"), blurb: msg("agents:lib.toolCatalog.tools.chart.blurb", "Turn numbers into a chart"), icon: "ChartColumn", prompt: msg("agents:lib.toolCatalog.tools.chart.prompt", "Make a chart of [your numbers]") }),
      lazyText({ id: "markets", title: msg("agents:lib.toolCatalog.tools.markets.title", "Prices and news"), blurb: msg("agents:lib.toolCatalog.tools.markets.blurb", "Stocks and crypto, today"), icon: "ChartCandlestick", prompt: msg("agents:lib.toolCatalog.tools.markets.prompt", "What's the price and latest news for [coin or stock]?") }),
      lazyText({ id: "look-photo", title: msg("agents:lib.toolCatalog.tools.lookPhoto.title", "Look at a photo"), blurb: msg("agents:lib.toolCatalog.tools.lookPhoto.blurb", "Read text, describe, explain"), icon: "ScanEye", prompt: msg("agents:lib.toolCatalog.tools.lookPhoto.prompt", "What's in this photo?"), attach: "photo" }),
    ],
  }),
  lazyText({
    id: "create",
    name: msg("agents:lib.toolCatalog.groups.create.name", "Create"),
    blurb: msg("agents:lib.toolCatalog.groups.create.blurb", "Pictures, video and writing"),
    icon: "ImagePlus",
    tools: [
      lazyText({ id: "image", title: msg("agents:lib.toolCatalog.tools.image.title", "Make an image"), blurb: msg("agents:lib.toolCatalog.tools.image.blurb", "Photos, art, text in pictures"), icon: "ImagePlus", prompt: msg("agents:lib.toolCatalog.tools.image.prompt", "Make an image of [what you want to see]") }),
      lazyText({ id: "logo", title: msg("agents:lib.toolCatalog.tools.logo.title", "Logo or design"), blurb: msg("agents:lib.toolCatalog.tools.logo.blurb", "Clean brand marks and posters"), icon: "PenTool", prompt: msg("agents:lib.toolCatalog.tools.logo.prompt", "Design a simple logo for [name], a [kind of business].") }),
      lazyText({ id: "edit-photo", title: msg("agents:lib.toolCatalog.tools.editPhoto.title", "Edit a photo"), blurb: msg("agents:lib.toolCatalog.tools.editPhoto.blurb", "Background, light, size, style"), icon: "Wand2", prompt: msg("agents:lib.toolCatalog.tools.editPhoto.prompt", "Remove the background from this photo."), attach: "photo" }),
      lazyText({ id: "video", title: msg("agents:lib.toolCatalog.tools.video.title", "Make a video"), blurb: msg("agents:lib.toolCatalog.tools.video.blurb", "From words; you approve first"), icon: "Clapperboard", prompt: msg("agents:lib.toolCatalog.tools.video.prompt", "Make a short video of [what happens]") }),
      lazyText({ id: "animate", title: msg("agents:lib.toolCatalog.tools.animate.title", "Animate a picture"), blurb: msg("agents:lib.toolCatalog.tools.animate.blurb", "Bring a photo to life"), icon: "Film", prompt: msg("agents:lib.toolCatalog.tools.animate.prompt", "Animate this picture: [what should move]"), attach: "photo" }),
      lazyText({ id: "photo-styles", title: msg("agents:lib.toolCatalog.tools.photoStyles.title", "Photo styles"), blurb: msg("agents:lib.toolCatalog.tools.photoStyles.blurb", "Anime, watercolour, clay and more"), icon: "Palette", href: `${AGENTIC_CHAT_PATH}/styles` }),
      lazyText({ id: "photo-to-video", title: msg("agents:lib.toolCatalog.tools.photoToVideo.title", "Photo to video"), blurb: msg("agents:lib.toolCatalog.tools.photoToVideo.blurb", "Wave, zoom, snow; you approve first"), icon: "Video", href: `${AGENTIC_CHAT_PATH}/styles?tab=video` }),
      lazyText({ id: "document", title: msg("agents:lib.toolCatalog.tools.document.title", "Document"), blurb: msg("agents:lib.toolCatalog.tools.document.blurb", "Word or PDF, ready to download"), icon: "FileText", prompt: msg("agents:lib.toolCatalog.tools.document.prompt", "Write a [kind of document] about [topic] that I can download.") }),
      lazyText({ id: "slides", title: msg("agents:lib.toolCatalog.tools.slides.title", "Slides"), blurb: msg("agents:lib.toolCatalog.tools.slides.blurb", "A deck from a topic or notes"), icon: "Presentation", prompt: msg("agents:lib.toolCatalog.tools.slides.prompt", "Make a slide deck about [topic] for [audience].") }),
      lazyText({ id: "social", title: msg("agents:lib.toolCatalog.tools.social.title", "Social posts"), blurb: msg("agents:lib.toolCatalog.tools.social.blurb", "Captions sized for each app"), icon: "Megaphone", prompt: msg("agents:lib.toolCatalog.tools.social.prompt", "Write posts for [Instagram, LinkedIn or X] about [topic]."), assistant: "builtin_social_media_manager" }),
      lazyText({ id: "story", title: msg("agents:lib.toolCatalog.tools.story.title", "Story or script"), blurb: msg("agents:lib.toolCatalog.tools.story.blurb", "Short fiction, scripts, outlines"), icon: "BookOpen", prompt: msg("agents:lib.toolCatalog.tools.story.prompt", "Write a short story about [premise].") }),
    ],
  }),
  lazyText({
    id: "life",
    name: msg("agents:lib.toolCatalog.groups.life.name", "Study and everyday"),
    blurb: msg("agents:lib.toolCatalog.groups.life.blurb", "Help with real life"),
    icon: "GraduationCap",
    tools: [
      lazyText({ id: "homework", title: msg("agents:lib.toolCatalog.tools.homework.title", "Homework help"), blurb: msg("agents:lib.toolCatalog.tools.homework.blurb", "Snap a question, learn step by step"), icon: "GraduationCap", prompt: msg("agents:lib.toolCatalog.tools.homework.prompt", "Help me solve this step by step."), attach: "photo", assistant: "builtin_tutor" }),
      lazyText({ id: "quiz", title: msg("agents:lib.toolCatalog.tools.quiz.title", "Quiz me"), blurb: msg("agents:lib.toolCatalog.tools.quiz.blurb", "Practice questions with a score"), icon: "ListChecks", prompt: msg("agents:lib.toolCatalog.tools.quiz.prompt", "Quiz me on [topic] with 5 questions.") }),
      lazyText({ id: "explain", title: msg("agents:lib.toolCatalog.tools.explain.title", "Explain simply"), blurb: msg("agents:lib.toolCatalog.tools.explain.blurb", "Hard ideas in plain words"), icon: "Lightbulb", prompt: msg("agents:lib.toolCatalog.tools.explain.prompt", "Explain [idea] in simple words.") }),
      lazyText({ id: "meal-plan", title: msg("agents:lib.toolCatalog.tools.mealPlan.title", "Meal plan"), blurb: msg("agents:lib.toolCatalog.tools.mealPlan.blurb", "Meals for the week and a grocery list"), icon: "Salad", prompt: msg("agents:lib.toolCatalog.tools.mealPlan.prompt", "Plan [number] days of meals for [who], [diet], with a grocery list."), assistant: "builtin_meal_planner" }),
      lazyText({ id: "fridge", title: msg("agents:lib.toolCatalog.tools.fridge.title", "Cook from my fridge"), blurb: msg("agents:lib.toolCatalog.tools.fridge.blurb", "A photo of ingredients to a plan"), icon: "Refrigerator", prompt: msg("agents:lib.toolCatalog.tools.fridge.prompt", "Here's what I have. Plan meals around it."), attach: "photo", assistant: "builtin_meal_planner" }),
      lazyText({ id: "trip", title: msg("agents:lib.toolCatalog.tools.trip.title", "Trip planner"), blurb: msg("agents:lib.toolCatalog.tools.trip.blurb", "A day-by-day itinerary"), icon: "Map", prompt: msg("agents:lib.toolCatalog.tools.trip.prompt", "Plan a [number]-day trip to [place] for [who]."), assistant: "builtin_trip_planner" }),
      lazyText({ id: "email", title: msg("agents:lib.toolCatalog.tools.email.title", "Write an email"), blurb: msg("agents:lib.toolCatalog.tools.email.blurb", "Clear, friendly, the right length"), icon: "Mail", prompt: msg("agents:lib.toolCatalog.tools.email.prompt", "Write a short, friendly email to [who] about [what].") }),
      lazyText({ id: "polish", title: msg("agents:lib.toolCatalog.tools.polish.title", "Polish my writing"), blurb: msg("agents:lib.toolCatalog.tools.polish.blurb", "Fix tone, grammar and flow"), icon: "SpellCheck", prompt: msg("agents:lib.toolCatalog.tools.polish.prompt", "Improve the clarity and flow of this text without changing its meaning: [paste your text]"), assistant: "builtin_writing_helper" }),
    ],
  }),
  lazyText({
    id: "files",
    name: msg("agents:lib.toolCatalog.groups.files.name", "Your files"),
    blurb: msg("agents:lib.toolCatalog.groups.files.blurb", "Bring your own material"),
    icon: "Paperclip",
    tools: [
      lazyText({ id: "ask-doc", title: msg("agents:lib.toolCatalog.tools.askDoc.title", "Ask a document"), blurb: msg("agents:lib.toolCatalog.tools.askDoc.blurb", "PDF, Word, slides, sheets"), icon: "FileSearch", prompt: msg("agents:lib.toolCatalog.tools.askDoc.prompt", "Summarise this file and list the key points."), attach: "file" }),
      lazyText({ id: "video-file", title: msg("agents:lib.toolCatalog.tools.videoFile.title", "Understand a video"), blurb: msg("agents:lib.toolCatalog.tools.videoFile.blurb", "What is said and shown, by time"), icon: "FileVideo", prompt: msg("agents:lib.toolCatalog.tools.videoFile.prompt", "What happens in this video?"), attach: "file" }),
      lazyText({ id: "transcribe", title: msg("agents:lib.toolCatalog.tools.transcribe.title", "Transcribe audio"), blurb: msg("agents:lib.toolCatalog.tools.transcribe.blurb", "Text with timestamps"), icon: "FileAudio", prompt: msg("agents:lib.toolCatalog.tools.transcribe.prompt", "Transcribe this recording."), attach: "file" }),
      lazyText({ id: "meeting-notes", title: msg("agents:lib.toolCatalog.tools.meetingNotes.title", "Meeting notes"), blurb: msg("agents:lib.toolCatalog.tools.meetingNotes.blurb", "Decisions and to-dos from a recording"), icon: "NotebookPen", prompt: msg("agents:lib.toolCatalog.tools.meetingNotes.prompt", "Turn this recording into meeting notes: a short summary, decisions, and action items with owners."), attach: "file" }),
      lazyText({ id: "search-email", title: msg("agents:lib.toolCatalog.tools.searchEmail.title", "Search my email"), blurb: msg("agents:lib.toolCatalog.tools.searchEmail.blurb", "Gmail, once Google is connected"), icon: "Mail", prompt: msg("agents:lib.toolCatalog.tools.searchEmail.prompt", "Find emails about [topic] from the last month.") }),
      lazyText({ id: "check-calendar", title: msg("agents:lib.toolCatalog.tools.checkCalendar.title", "Check my calendar"), blurb: msg("agents:lib.toolCatalog.tools.checkCalendar.blurb", "Your Google Calendar events"), icon: "CalendarDays", prompt: msg("agents:lib.toolCatalog.tools.checkCalendar.prompt", "What's on my calendar [this week]?") }),
      lazyText({ id: "my-github", title: msg("agents:lib.toolCatalog.tools.myGithub.title", "My GitHub"), blurb: msg("agents:lib.toolCatalog.tools.myGithub.blurb", "Once GitHub is connected"), icon: "GitBranch", prompt: msg("agents:lib.toolCatalog.tools.myGithub.prompt", "Summarise open pull requests in [repo].") }),
      lazyText({ id: "my-portfolio", title: msg("agents:lib.toolCatalog.tools.myPortfolio.title", "My portfolio"), blurb: msg("agents:lib.toolCatalog.tools.myPortfolio.blurb", "Once a wallet address is added"), icon: "Wallet", prompt: msg("agents:lib.toolCatalog.tools.myPortfolio.prompt", "Show my Hyperliquid positions and today's prices.") }),
      lazyText({ id: "voice", title: msg("agents:lib.toolCatalog.tools.voice.title", "Talk by voice"), blurb: msg("agents:lib.toolCatalog.tools.voice.blurb", "Speak and hear the answer"), icon: "AudioLines", action: "voice" }),
    ],
  }),
  lazyText({
    id: "auto",
    name: msg("agents:lib.toolCatalog.groups.auto.name", "Automate"),
    blurb: msg("agents:lib.toolCatalog.groups.auto.blurb", "Runs while you're away"),
    icon: "AlarmClock",
    tools: [
      lazyText({ id: "daily-brief", title: msg("agents:lib.toolCatalog.tools.dailyBrief.title", "Daily brief"), blurb: msg("agents:lib.toolCatalog.tools.dailyBrief.blurb", "News on your topics each morning"), icon: "Newspaper", prompt: msg("agents:lib.toolCatalog.tools.dailyBrief.prompt", "Every morning at [time], send me the top news about [topic].") }),
      lazyText({ id: "reminder", title: msg("agents:lib.toolCatalog.tools.reminder.title", "Reminders"), blurb: msg("agents:lib.toolCatalog.tools.reminder.blurb", "Once or on repeat"), icon: "BellRing", prompt: msg("agents:lib.toolCatalog.tools.reminder.prompt", "Remind me [when] to [what].") }),
      lazyText({ id: "scheduled", title: msg("agents:lib.toolCatalog.tools.scheduled.title", "Scheduled tasks"), blurb: msg("agents:lib.toolCatalog.tools.scheduled.blurb", "See and change what runs when"), icon: "AlarmClock", href: `${AGENTIC_CHAT_PATH}/scheduled` }),
    ],
  }),
  lazyText({
    id: "you",
    name: msg("agents:lib.toolCatalog.groups.you.name", "Yours"),
    blurb: msg("agents:lib.toolCatalog.groups.you.blurb", "Personal and private"),
    icon: "UserRound",
    tools: [
      lazyText({ id: "assistants", title: msg("agents:lib.toolCatalog.tools.assistants.title", "Assistants"), blurb: msg("agents:lib.toolCatalog.tools.assistants.blurb", "Tutor, meal planner, or your own"), icon: "Bot", href: `${AGENTIC_CHAT_PATH}/assistants` }),
      lazyText({ id: "projects", title: msg("agents:lib.toolCatalog.tools.projects.title", "Projects"), blurb: msg("agents:lib.toolCatalog.tools.projects.blurb", "Group chats and files together"), icon: "Folder", href: `${AGENTIC_CHAT_PATH}/projects` }),
      lazyText({ id: "library", title: msg("agents:lib.toolCatalog.tools.library.title", "Library"), blurb: msg("agents:lib.toolCatalog.tools.library.blurb", "Every picture, video and document"), icon: "Images", href: LIBRARY_PATH }),
      lazyText({ id: "connectors", title: msg("agents:lib.toolCatalog.tools.connectors.title", "Connectors"), blurb: msg("agents:lib.toolCatalog.tools.connectors.blurb", "Google, GitHub, wallets and more"), icon: "Plug", href: `${AGENTIC_CHAT_PATH}/connectors` }),
      lazyText({ id: "memory", title: msg("agents:lib.toolCatalog.tools.memory.title", "Memory"), blurb: msg("agents:lib.toolCatalog.tools.memory.blurb", "What it remembers about you"), icon: "Brain", action: "memory" }),
      lazyText({ id: "temporary", title: msg("agents:lib.toolCatalog.tools.temporary.title", "Temporary chat"), blurb: msg("agents:lib.toolCatalog.tools.temporary.blurb", "Nothing is saved"), icon: "EyeOff", action: "temporary" }),
      lazyText({ id: "your-data", title: msg("agents:lib.toolCatalog.tools.yourData.title", "Your data"), blurb: msg("agents:lib.toolCatalog.tools.yourData.blurb", "Export or delete everything"), icon: "Shield", action: "privacy" }),
    ],
  }),
];

/**
 * A tool whose feature is switched off (chat-features.js) is not listed,
 * searched, counted or found by `?tool=`: "Talk by voice" with voice mode,
 * the Assistants page and the tools that pick an assistant with assistants.
 * An assistant tool only loses its assistant, so its prompt still works.
 */
export function toolEnabled(tool) {
  if (!VOICE_MODE_ENABLED && tool.action === "voice") return false;
  if (!ASSISTANTS_ENABLED && tool.href === `${AGENTIC_CHAT_PATH}/assistants`) return false;
  if (!PROJECTS_ENABLED && tool.href === `${AGENTIC_CHAT_PATH}/projects`) return false;
  return true;
}
for (const g of TOOL_GROUPS) {
  g.tools = g.tools.filter(toolEnabled);
  if (!ASSISTANTS_ENABLED) for (const tool of g.tools) delete tool.assistant;
}

/* Tools are copied when looked up, not here: a copy made at module load
   would freeze their text in English (titles are translated on read). */
const BY_ID = new Map(TOOL_GROUPS.flatMap((g) => g.tools.map((t) => [t.id, { tool: t, group: g.id }])));

export const TOOL_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;

export function toolById(id) {
  const hit = typeof id === "string" && TOOL_ID_RE.test(id) && BY_ID.get(id);
  return hit ? { ...hit.tool, group: hit.group } : null;
}

export const toolCount = () => BY_ID.size;

/** Case-insensitive match on title and blurb; groups with no match drop out. */
export function searchTools(query, groupId = null) {
  const q = String(query || "").trim().toLowerCase();
  return TOOL_GROUPS.filter((g) => !groupId || g.id === groupId)
    .map((g) => ({ ...g, tools: q ? g.tools.filter((t) => `${t.title} ${t.blurb}`.toLowerCase().includes(q)) : g.tools }))
    .filter((g) => g.tools.length);
}

/** Where a tool tile goes from the All tools page. */
export function toolHref(tool) {
  if (!tool) return AGENTIC_CHAT_PATH;
  if (tool.href) return tool.href;
  return `${AGENTIC_CHAT_PATH}?tool=${encodeURIComponent(tool.id)}`;
}
