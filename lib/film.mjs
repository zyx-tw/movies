// Film titles differ across sources: Vieshow puts the version in front ("(3D 數位)復仇者聯盟：末日崛起"),
// Broadway has a separate English title, atmovies sometimes uses another Chinese title.
// A query matches when its normalised form is part of a normalised title.

/** Lower case, full-width to half-width, without spaces, punctuation and a leading "(version)". */
export function normalise(title) {
  return String(title ?? "")
    .normalize("NFKC")
    .replace(/^\s*\([^)]*\)\s*/, "")
    .toLowerCase()
    .replace(/[\s:：·・\-_,，.。!！?？'"「」『』《》()（）]/g, "")
}

/** The version a Vieshow title carries in front, e.g. "3D 數位", or "". */
export function versionOf(title) {
  return /^\s*\(([^)]*)\)/.exec(String(title ?? "").normalize("NFKC"))?.[1].trim() ?? ""
}

/**
 * Does the query name this film?
 * @param {string} query
 * @param {...string} titles the film's titles in one source (Chinese, English)
 */
export function matches(query, ...titles) {
  const q = normalise(query)
  if (!q) return false
  return titles.some((t) => normalise(t).includes(q))
}
