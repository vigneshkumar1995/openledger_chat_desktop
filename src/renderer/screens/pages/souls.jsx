/** Souls: the catalogue on the left, the selected Soul's profile on the right. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Info, Link2, Lock, MessageCircle, MessageCirclePlus, Users } from "lucide-react";
import { agenticApi } from "@/lib/agentic-v2/agentic-api";
import { cacheSouls, recentSoulChats, rememberSoulPreview, soulCategoryTags, soulChatHref, soulForChatUi, soulPrimaryCategory, soulThreadHref, soulTint } from "@/lib/agentic-v2/souls";
import { useSendGate } from "@/lib/chat/send-gate";
import { ActionButtons, popupActions } from "../../kit/actions";
import { DetailsEmpty, MoreItems, PageFrame, PageState, Picture, Section, Spacer, Table, ViewSwitch, showDetails } from "../../kit/page";
import { useCollection } from "../../kit/use-collection";
import { usePages } from "../../kit/use-pages";
import { usePref } from "../../kit/use-pref";
import { SearchBox, Tabs } from "../../workbench/controls";
import { go } from "../../workbench/history/history-provider";
import { showNotice } from "../../workbench/notice";

const PAGE_SIZE = 48;
const SEARCH_WAIT_MS = 280;
const toneOf = (soul) => ({ "--tone": soulTint(soulPrimaryCategory(soul.category))[1] });
const slugOf = (soul) => soul.slug || soul.id;
/** Something the Soul says is quoted; its description is not. */
const lineOf = (soul) => {
  const said = soul.sample_chat?.[0] || soul.opening_message;
  return said ? `“${said}”` : soul.bio;
};
const Face = ({ soul, className = "" }) => <span className={`kit-face ${className}`} style={toneOf(soul)}><Picture src={soul.image_url} fallback={<span aria-hidden>{(soul.name || "S").trim().slice(0, 1)}</span>} /></span>;

export function Souls() {
  const { t } = useTranslation("agents");
  const api = useMemo(() => agenticApi(), []);
  const { signedIn } = useSendGate();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState([]);
  const [view, setView] = usePref("souls", "grid", (v) => ["grid", "list"].includes(v));

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), text.trim() ? SEARCH_WAIT_MS : 0);
    return () => clearTimeout(timer);
  }, [text]);
  const load = useCallback(
    async (cursor) => {
      const body = await api.listSouls({ limit: PAGE_SIZE, ...(cursor ? { cursor } : {}), ...(q ? { q } : {}), ...(category ? { category } : {}) });
      const raw = Array.isArray(body) ? body : (body?.souls ?? []);
      const items = raw.map(soulForChatUi).filter(Boolean);
      cacheSouls(items);
      /* The full list names every category; a filtered one would drop the others. */
      if (!q && !category && !cursor) setCategories(body?.categories?.length ? body.categories : [...new Set(raw.flatMap((s) => soulCategoryTags(s.category)))]);
      return { items, next: typeof body?.next_cursor === "string" ? body.next_cursor : null };
    },
    [api, q, category],
  );
  const list = usePages(load);
  const souls = list.items ?? [];
  const recent = useRecent(api, signedIn, souls);

  const talk = (soul, starter) => {
    if (!soul.available) return;
    rememberSoulPreview(soul);
    go(soulChatHref(slugOf(soul), starter));
  };
  const resume = ({ soul, thread }) => {
    rememberSoulPreview(soul);
    go(soulThreadHref(slugOf(soul), thread.id));
  };
  const chatWith = (soul) => recent.find((r) => r.soul.id === soul.id);
  const copyLink = async (soul) => {
    try {
      await navigator.clipboard.writeText(`${__WEB_ORIGIN__}${soulChatHref(slugOf(soul))}`);
      showNotice(t("souls.card.linkCopied", "Link copied"), 2500);
    } catch {
      showNotice("The link couldn’t be copied.");
    }
  };
  const actionsFor = (soul) => {
    const last = soul.available ? chatWith(soul) : null;
    return [
      { id: "resume", label: t("souls.continueWith", "Continue with {{name}}", { name: soul.name }), icon: MessageCircle, primary: true, enabled: Boolean(last), run: () => resume(last), testId: "soul-continue-talk" },
      { id: "talk", label: last ? t("souls.newChatWith", "New chat with {{name}}", { name: soul.name }) : t("souls.talkTo", "Talk to {{name}}", { name: soul.name }), icon: last ? MessageCirclePlus : MessageCircle, primary: !last, enabled: soul.available, run: () => talk(soul), testId: "soul-talk" },
      null,
      { id: "link", label: t("souls.card.copyLink", "Copy link"), icon: Link2, run: () => copyLink(soul), testId: "soul-copy-link" },
    ];
  };
  const collection = useCollection(souls, {
    keyOf: (s) => s.id,
    grid: view === "grid",
    onOpen: (soul) => (soul.available ? (chatWith(soul) ? resume(chatWith(soul)) : talk(soul)) : showDetails()),
    onPreview: showDetails,
    onMenu: ([soul]) => popupActions([...actionsFor(soul), { id: "info", label: t("souls.card.viewProfile", "View profile"), run: () => {
      collection.select(soul);
      showDetails();
    } }]),
  });
  const { current } = collection;
  const searching = Boolean(q || category);
  const rowProps = (soul) => ({ "data-testid": "soul-card", "data-soul-slug": soul.slug, "data-soul-available": soul.available ? "1" : "0" });

  return (
    <PageFrame
      title="Souls"
      data-testid="souls-hub"
      tools={<>
        <SearchBox page className="kit-search" value={text} onChange={setText} placeholder={t("souls.catalog.search", "Search by name, role, or topic")} onDown={collection.focus} data-testid="souls-search" />
        <ViewSwitch value={view} onChange={setView} />
      </>}
      scope={<div data-testid="souls-categories" className="min-w-0"><Tabs label="Category" value={category} onChange={setCategory} tabs={[["", t("souls.catalog.all", "All")], ...categories.map((c) => [c, c])]} /></div>}
      status={<><span aria-live="polite">{`${souls.length}${list.next === null ? "" : "+"} Souls`}</span><Spacer /><span className="truncate">{t("souls.catalog.disclaimer", "Souls are AI characters, not real people.")}</span></>}
      details={current ? <Profile key={current.id} soul={current} actions={actionsFor(current)} onStarter={(s) => talk(current, s)} /> : <DetailsEmpty>{t("souls.hero.subtitle", "Friends, tutors, coaches and storytellers, each with their own way of talking.")} Select one to read about it; double-click to start talking.</DetailsEmpty>}
    >
      {!searching && recent.length ? (
        <section className="kit-shelf" aria-label={t("souls.continue.title", "Continue")} data-testid="souls-continue">
          <h2>{t("souls.continue.title", "Continue")}</h2>
          <div>
            {recent.map((r) => (
              <button key={r.thread.id} type="button" className="wb-tool-item" aria-label={t("souls.continueWith", "Continue with {{name}}", { name: r.soul.name })} onClick={() => resume(r)} data-testid="soul-continue">
                <Face soul={r.soul} className="kit-face-small" />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.thread.title || r.soul.name}</span><span className="block truncate text-xs text-muted">{r.soul.name}{r.soul.role ? `, ${r.soul.role}` : ""}</span></span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <div data-testid="souls-catalog">
        {list.items === null ? <PageState busy title={t("souls.catalog.loading", "Loading Souls…")} />
          : list.status === "error" ? <PageState icon={Users} title={t("souls.errors.load", "Could not load Souls.")} action={<button type="button" className="wb-button" onClick={list.reload}>Try again</button>} />
          : !souls.length ? <PageState icon={Users} title={searching ? t("souls.catalog.noMatch", "No Souls match that search.") : t("souls.catalog.none", "No Souls are available yet.")} />
          : view === "grid" ? (
            <ul role="listbox" aria-label="Souls" className="kit-cards" {...collection.rootProps}>
              {souls.map((soul) => (
                <li key={soul.id} role="option" className="kit-card" aria-label={`${soul.name}, ${soul.role}${soul.available ? "" : `. ${t("souls.comingSoon", "Coming soon")}`}`} style={toneOf(soul)} {...rowProps(soul)} {...collection.itemProps(soul)}>
                  <Face soul={soul} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2"><b className="truncate">{soul.name}</b>{soul.available ? null : <Soon />}</span>
                    <span className="kit-role">{soul.role}</span>
                    <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{lineOf(soul)}</span>
                  </span>
                  <span className="kit-hover">
                    <button type="button" tabIndex={-1} className="wb-icon" aria-label={t("souls.card.viewProfile", "View profile")} title={t("souls.card.viewProfile", "View profile")} onClick={showDetails}><Info /></button>
                    {soul.available ? <button type="button" tabIndex={-1} className="wb-icon" aria-label={t("souls.talkTo", "Talk to {{name}}", { name: soul.name })} title={t("souls.talkTo", "Talk to {{name}}", { name: soul.name })} onClick={(e) => (e.stopPropagation(), talk(soul))}><MessageCircle /></button> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Table label="Souls" items={souls} collection={collection} rowProps={rowProps} columns={[
              { id: "name", label: "Name", cell: (s) => <span className="kit-cell-name"><Face soul={s} className="kit-face-mini" /><span className="truncate">{s.name}</span>{s.available ? null : <Soon />}</span> },
              { id: "role", label: "Role", width: "26%", cell: (s) => s.role },
              { id: "category", label: "Category", width: 130, min: 640, cell: (s) => soulCategoryTags(s.category).join(", ") },
              { id: "traits", label: t("souls.profile.personality", "Personality"), width: "26%", min: 800, cell: (s) => (s.traits ?? []).join(", ") },
            ]} />
          )}
      </div>
      {souls.length ? <MoreItems list={list} /> : null}
    </PageFrame>
  );
}

function Soon() {
  const { t } = useTranslation("agents");
  return <span className="kit-tag"><Lock aria-hidden />{t("souls.comingSoon", "Coming soon")}</span>;
}

/** Recent chats with a Soul. The catalogue page on show may not hold every one of them, so the missing are asked for. */
function useRecent(api, signedIn, souls) {
  const [chats, setChats] = useState([]);
  const [others, setOthers] = useState([]);
  useEffect(() => {
    if (!signedIn) return setChats([]);
    let live = true;
    api.listThreads({ limit: 50 }).then((b) => live && setChats(Array.isArray(b?.threads) ? b.threads : [])).catch(() => {});
    return () => {
      live = false;
    };
  }, [api, signedIn]);
  const missing = [...new Set(chats.map((c) => c.soul_id).filter((id) => id && ![...souls, ...others].some((s) => s.id === id)))].slice(0, 6).join(",");
  useEffect(() => {
    if (!missing) return undefined;
    let live = true;
    void Promise.all(missing.split(",").map((id) => api.getSoul(id).catch(() => null))).then((found) => {
      const extra = found.map(soulForChatUi).filter(Boolean);
      if (!live || !extra.length) return;
      cacheSouls(extra);
      setOthers((now) => [...now, ...extra]);
    });
    return () => {
      live = false;
    };
  }, [api, missing]);
  return useMemo(() => recentSoulChats(chats, [...souls, ...others.filter((o) => !souls.some((s) => s.id === o.id))]).filter(({ soul }) => soul.available), [chats, souls, others]);
}

function Profile({ soul, actions, onStarter }) {
  const { t } = useTranslation("agents");
  const tags = (list) => <div className="flex flex-wrap gap-1.5">{list.map((x) => <span key={x} className="kit-tag">{x}</span>)}</div>;
  return (
    <div className="flex h-full min-h-0 flex-col" style={toneOf(soul)} data-testid="soul-profile">
      <div className="wb-scroll min-h-0 flex-1">
        <div className="kit-cover"><Picture src={soul.cover_url} fallback={<Picture src={soul.image_url} fallback={null} />} /></div>
        <div className="px-4 pb-5">
          <Face soul={soul} className="kit-face-large" />
          <h2 className="mt-2 text-base font-semibold text-ink">{soul.name}</h2>
          <p className="kit-role">{soul.role}</p>
          {soul.available ? null : <p className="mt-2 text-xs text-muted" data-testid="soul-coming-soon-note">{t("souls.profile.comingSoonNote", "{{name}} is coming soon.", { name: soul.name })}</p>}
          <p className="mt-3 select-text text-[13px] leading-relaxed text-ink">{soul.bio}</p>
          {soul.traits?.length ? <Section title={t("souls.profile.personality", "Personality")}>{tags(soul.traits)}</Section> : null}
          {soul.good_for?.length ? <Section title={t("souls.profile.goodFor", "Good for")}>{tags(soul.good_for)}</Section> : null}
          {soul.starters?.length && soul.available ? <Section title={t("souls.profile.startWith", "Start with")}><div className="-mx-2">{soul.starters.map((s) => <button key={s} type="button" className="wb-row !h-auto w-full !items-start py-1.5 text-left" onClick={() => onStarter(s)} data-testid="soul-starter"><MessageCircle aria-hidden className="mt-0.5" /><span className="min-w-0 flex-1">{s}</span></button>)}</div></Section> : null}
          {soul.sample_chat?.length ? <Section title={t("souls.profile.sampleChat", "Sample chat")}><div className="kit-sample">{soul.sample_chat.map((line, i) => <p key={i} data-mine={i % 2 ? "" : undefined}>{line}</p>)}</div></Section> : null}
          {soulCategoryTags(soul.category).includes("Wellness") ? <p className="mt-4 text-xs text-muted">{t("souls.profile.wellnessNote", "A friendly AI character. Not medical, mental health or fitness advice.")}</p> : null}
        </div>
      </div>
      <div className="kit-details-foot"><ActionButtons actions={actions} /></div>
    </div>
  );
}
