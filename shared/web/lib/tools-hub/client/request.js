export const FILE_FIELD_TYPES = Object.freeze(new Set(["image", "mask", "audio", "video", "file"]));

/** Required on multipart runs: a plain cross-site HTML form cannot set it. */
export const RUN_HEADER = "x-tools-run";

export const runUrl = (slug) => `/api/tools/${encodeURIComponent(slug)}/run`;
export const jobUrl = (id) => `/api/tools/jobs/${encodeURIComponent(id)}`;

const isFileField = (field) => FILE_FIELD_TYPES.has(field.type);
const asList = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const present = (value) => value !== undefined && value !== null && value !== "";

function partName(file, field) {
  if (typeof file.name === "string" && file.name) return file.name;
  return field.type === "mask" ? `${field.id}.png` : field.id;
}

/**
 * The fetch arguments for one run. User content only ever goes in the body.
 * `values` holds field values keyed by field id (files as File/Blob, mask
 * fields already turned into a PNG Blob); `extra` holds workspace controls
 * that are not catalog fields (aspect, count, duration, consent).
 */
export function buildRunRequest({ slug, fields, values, extra = {} }) {
  const plain = fields.filter((f) => !isFileField(f) && present(values[f.id])).map((f) => [f.id, values[f.id]]);
  const inputs = { ...Object.fromEntries(plain), ...extra };
  const parts = fields.filter(isFileField).flatMap((f) => asList(values[f.id]).map((file) => [f, file]));
  if (!parts.length) {
    return {
      url: runUrl(slug),
      init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inputs }), credentials: "include" },
    };
  }
  const form = new FormData();
  form.append("inputs", JSON.stringify(inputs));
  parts.forEach(([field, file]) => form.append(field.id, file, partName(file, field)));
  return { url: runUrl(slug), init: { method: "POST", headers: { [RUN_HEADER]: "1" }, body: form, credentials: "include" } };
}
