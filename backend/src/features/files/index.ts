// Public API — only these exports may be called by other features (currently: bot).
export {
  ingestFile,
  listCategories,
  listTags,
  createCategory,
  createTag,
  getOrCreateCategoryByThread,
  getOrCreateTagByName,
  createCategoryTopic,
  syncCategoryTopicName,
  renameCategoriesForTopic,
} from "./service";
export {
  getFileByUniqueId,
  toggleFavorite,
  searchFiles,
  getCategoryByIdForUser,
  renameCategory,
  deleteCategory,
  countFilesByCategory,
  renameTag,
  deleteTag,
  countFilesByTag,
  getRecentFiles,
  getStats,
} from "./queries";
