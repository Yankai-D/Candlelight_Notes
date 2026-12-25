import { z } from 'zod';
import { folderSchema, folderAncestors } from './folders.mjs';

// Catalog placement is used only when a document first enters the collection.
export const libraryPlacementSchema = z.object({
  folder: folderSchema,
  inTree: z.boolean().default(true),
});

// Older versions recorded only preparation.completedAt. Reading, edits and
// restoring a snapshot all change updatedAt, so never use it as a substitute.
export function latestGeneration(document) {
  let time = 0;
  for (const edition of [document, ...Object.values(document.notebooks || {})]) {
    const date = edition.generatedAt ?? edition.preparation?.completedAt;
    if (Number.isSafeInteger(date) && date <= 8640000000000000 && date > time) time = date;
  }
  return time;
}

export function importedAt(document) {
  const date = document.createdAt;
  return Number.isSafeInteger(date) && date > 0 && date <= 8640000000000000 ? date : 0;
}

export function orderLibraryDocuments(documents) {
  const times = new Map(documents.map(d => [d, latestGeneration(d)]));
  return [...documents].sort((a, b) => Number(!!times.get(a)) - Number(!!times.get(b))
    || (times.get(b) || importedAt(b)) - (times.get(a) || importedAt(a))
    || (a.library?.order ?? 10000) - (b.library?.order ?? 10000)
    || importedAt(b) - importedAt(a) || a.id.localeCompare(b.id));
}

// Sort the view, never the persisted folder map or the bundle's source order.
export function orderLibraryFolders(collection, documents) {
  const times = new Map();
  for (const doc of documents) {
    const time = latestGeneration(doc) || importedAt(doc);
    const folder = collection.items[doc.id]?.folderId;
    if (!time || !folder || time <= (times.get(folder) || 0)) continue;
    for (const {id} of folderAncestors(collection, folder)) times.set(id, Math.max(times.get(id) || 0, time));
  }
  return [...collection.folders].sort((a,b) => (times.get(b.id) || 0) - (times.get(a.id) || 0));
}

// Catalog editions only add new papers. User notes, versions and reading
// positions always win; a removed paper stays removed on subsequent visits.
export function mergeLibrary(stored, catalog, removed = []) {
  const removedIds = new Set(removed);
  const existing = new Set(stored.map(d => d.id));
  const added = catalog.filter(d => !existing.has(d.id) && !removedIds.has(d.id));
  const all = [...stored, ...added];
  const hasPapers = all.some(d => d.library);
  const documents = all.filter(d => !(hasPapers && d.id === 'attention-demo' && d.demo && d.revision === 0 && !d.versions.length));
  return { documents: orderLibraryDocuments(documents), added };
}
