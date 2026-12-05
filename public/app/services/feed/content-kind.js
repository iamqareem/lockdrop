/**
 * Content kinds for the feed.
 *
 * Derived from metadata the browser already has, so no schema change and no
 * backend work is needed. A drop attached to a roadmap is learning material;
 * everything else is a standalone file or link.
 */
export function contentKind(drop) {
  return drop?.roadmapSlug ? "learning" : "resource";
}

/** Splits drops into the two kinds without copying or mutating them. */
export function partitionByKind(drops = []) {
  const learning = [];
  const resources = [];
  for (const drop of drops) {
    if (contentKind(drop) === "learning") learning.push(drop);
    else resources.push(drop);
  }
  return { learning, resources };
}
