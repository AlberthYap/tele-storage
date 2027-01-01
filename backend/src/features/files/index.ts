// Public API — only these exports may be called by other features (currently: bot).
export {
  ingestFile,
  listCategories,
  listTags,
  createTag,
  getOrCreateCategoryByThread,
  getOrCreateTagByName,
  createCategoryWithTopic,
  updateCategory,
  renameCategoriesForTopic,
} from "./service";
export {
  getFileByUniqueId,
  toggleFavorite,
  searchFiles,
  getCategoryByIdForUser,
  deleteCategory,
  countFilesByCategory,
  renameTag,
  deleteTag,
  countFilesByTag,
  getRecentFiles,
  getStats,
} from "./queries";
