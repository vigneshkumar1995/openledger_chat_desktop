/**
 * The site's long CONTENT (tool catalogue, tool-page sections, model pages,
 * SEO pages) as translatable documents — see lib/i18n/document.mjs.
 *
 * scripts/i18n-documents.mjs flattens each source into its namespace; the
 * pages swap the strings back in with localizeDocument() and the SAME skip
 * list, so the two can never disagree about which fields are text.
 *
 * Each namespace is page-only (PAGE_ONLY_NAMESPACES): read on the server with
 * getServerT and never sent to the browser as a whole.
 *
 * `skip` = fields that hold values, not reader-facing text. They stay English:
 * ids and slugs, icons and media paths, and anything a server or model reads
 * (a tool's `config` holds the prompt sent to the model; an option's `value`
 * and `prompt` are what the run request carries).
 *
 * IMPORT-FREE: loaded by Node scripts and by components alike.
 */
export const CONTENT_DOCUMENTS = Object.freeze({
  toolsContent: {
    /* lib/tools-hub/catalog/*.json — arrays of tools, keyed by slug */
    catalog: {
      files: ["audio", "business", "fun", "image", "life", "photo", "study", "uncensored", "video", "writing"].map(
        (f) => `lib/tools-hub/catalog/${f}.json`,
      ),
      skip: ["family", "status", "aliases", "icon", "keywords", "config", "type", "default", "accept", "of", "value", "prompt", "related", "image", "display", "layout", "preview"],
    },
    /* lib/tools-hub/landing/*.json — tool-page sections, objects keyed by slug */
    visual: {
      files: ["audio", "business", "fun", "image", "life", "photo", "study", "uncensored", "writing"].map(
        (f) => `lib/tools-hub/landing/${f}.json`,
      ),
      skip: ["kind", "image", "persona"],
    },
  },
  modelsContent: {
    /* components/models-page/content/models.json — { templates, models: { <slug>: … } } */
    "": {
      files: ["components/models-page/content/models.json"],
      /* "$image" etc.: skip only media paths — templates.image / templates.video are text. */
      skip: ["category", "family", "$image", "$poster", "$video", "value"],
    },
    /* components/models-page/content/extra-models.js — hand-written pages for models
       not in models.json yet ("extra.gemini-helium.hook"). "cols" are model names. */
    extra: {
      files: ["components/models-page/content/extra-models.js#EXTRA_MODEL_COPY"],
      skip: ["category", "specsStyle", "color", "$image", "$poster", "$video", "value", "cols"],
    },
  },
  seoContent: {
    /* lib/seo-pages/pages-data.js PAGES — records keyed by path */
    pages: {
      files: ["lib/seo-pages/pages-data.js#PAGES"],
      skip: ["kind", "lists", "publishAt", "related", "updated", "approved", "lastmod", "variant", "width", "height"],
    },
  },
  /* Hand-built marketing pages, each from a copy bundle with its review
     markers stripped (lib/i18n/review-flags.js). [ADD: …] notes (add, todo,
     byline) are drafts for the team, not copy, so they stay English. */
  pagesContent: {
    /* lib/explainer-pages/*.js PAGE — a list keyed by path ("explainers.abliteration-ai.h1") */
    explainers: {
      files: ["lib/explainer-pages/copy.js#EXPLAINER_COPY"],
      skip: ["t", "updated", "width", "height", "poster", "video", "img", "key", "tone", "mark", "todo", "byline", "add"],
    },
    /* components/models-page/landing/configs/*.js — keyed by route slug ("landings.kling-v4-0.answer") */
    landings: {
      files: ["components/models-page/landing/configs/copy.js#LANDING_COPY"],
      skip: ["kind", "vendor", "updated", "hero", "poster", "video", "og", "img", "icon", "ratio", "live", "ids", "type", "tone", "key", "width", "height", "add", "todo", "byline"],
    },
    /* lib/alternative-pages/*.js PAGE — keyed by path ("alternatives.venice-alternative.h1").
       "img" / "video" / "poster" are media paths; "n" is a step number. */
    alternatives: {
      files: ["lib/alternative-pages/copy.js#ALTERNATIVE_COPY"],
      skip: ["updated", "width", "height", "img", "video", "poster", "n"],
    },
    /* components/models-page/astra-63/data.js ("astra.caps.title") */
    astra: {
      files: ["components/models-page/astra-63/copy.js#ASTRA_COPY"],
      skip: ["kind", "vendor", "updated", "hero", "poster", "video", "og", "img", "icon", "ratio", "live", "ids", "type", "tone", "key", "width", "height", "add", "todo", "byline"],
    },
  },
});

/** The skip list for one namespace + prefix ("toolsContent", "catalog"). */
export const contentSkip = (ns, prefix) => CONTENT_DOCUMENTS[ns][prefix].skip;
