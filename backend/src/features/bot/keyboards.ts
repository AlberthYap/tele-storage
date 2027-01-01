type InlineButton = { text: string; callback_data: string };

export const CB = {
  NOOP: "noop", // decorative buttons (page counter, disabled arrows)
  CAT_NEW: "cat:new",
  TAG_NEW: "tag:new",
  TAG_DONE: "tag:done",
  DATE_PICK: "date:pick",
  DATE_SKIP: "date:skip",
  CONFIRM_SAVE: "confirm:save",
  CONFIRM_EDIT: "confirm:edit",
  CONFIRM_CANCEL: "confirm:cancel",
  CAT_PREFIX: "cat:",
  TAG_PREFIX: "tag:",
  DATE_PREFIX: "date:",
  CONFIRM_PREFIX: "confirm:",
  FAV_PREFIX: "fav:",
  // Browse flow (separate prefixes to avoid conflict with upload flow)
  BCAT_PREFIX: "bcat:",
  BCAT_SKIP: "bcat:skip",
  BQUERY_SKIP: "bquery:skip",
  BTAG_PREFIX: "btag:",
  BTAG_SKIP: "btag:skip",
  BTAG_DONE: "btag:done",
  BDATE_SKIP: "bdate:skip",
  BDATE_PICK: "bdate:pick",
  BROWSE_PREV: "browse:prev",
  BROWSE_NEXT: "browse:next",
  BROWSE_FAV: "browse:fav",
  BROWSE_SELECT: "browse:select",
  BROWSE_DOWNLOAD_SELECTED: "browse:dl_selected",
  BROWSE_CLOSE: "browse:close",
  // Manage flow (rename/delete category & tag)
  MGT_CAT_PREFIX: "mgt:cat:",
  MGT_TAG_PREFIX: "mgt:tag:",
  MGT_PAGE_PREFIX: "mgt:page:",
  MGT_CONFIRM_DELETE: "mgt:confirm_delete",
  MGT_CANCEL: "mgt:cancel",
  // List paging for upload/browse pickers. Must not start with "cat:"/"tag:"/"bcat:"/"btag:".
  CAT_PAGE_PREFIX: "catpg:",
  TAG_PAGE_PREFIX: "tagpg:",
  BCAT_PAGE_PREFIX: "bcatpg:", // followed by "s:" (with "all categories" button) or "n:"
  BTAG_PAGE_PREFIX: "btagpg:",
} as const;

// Telegram rejects oversized inline keyboards, so long category/tag lists are paged.
export const LIST_PAGE_SIZE = 8;

function pageOf<T>(items: T[], page: number): { slice: T[]; page: number; totalPages: number } {
  const totalPages = Math.max(1, Math.ceil(items.length / LIST_PAGE_SIZE));
  const p = Math.min(Math.max(page, 0), totalPages - 1);
  return { slice: items.slice(p * LIST_PAGE_SIZE, (p + 1) * LIST_PAGE_SIZE), page: p, totalPages };
}

function pageNavRow(prefix: string, page: number, totalPages: number): InlineButton[] | null {
  if (totalPages <= 1) return null;
  return [
    { text: page > 0 ? "◀" : "·", callback_data: page > 0 ? `${prefix}${page - 1}` : CB.NOOP },
    { text: `${page + 1} / ${totalPages}`, callback_data: CB.NOOP },
    {
      text: page < totalPages - 1 ? "▶" : "·",
      callback_data: page < totalPages - 1 ? `${prefix}${page + 1}` : CB.NOOP,
    },
  ];
}

// The page an item sits on, so re-rendering after a toggle keeps the user where they were.
export function pageContaining(items: { id: string }[], id: string): number {
  const idx = items.findIndex((i) => i.id === id);
  return idx < 0 ? 0 : Math.floor(idx / LIST_PAGE_SIZE);
}

const MGT_PAGE_SIZE = 8;

export function manageListKeyboard(
  items: { id: string; name: string }[],
  prefix: string,
  page: number,
): { inline_keyboard: InlineButton[][] } {
  const start = page * MGT_PAGE_SIZE;
  const pageItems = items.slice(start, start + MGT_PAGE_SIZE);
  const totalPages = Math.ceil(items.length / MGT_PAGE_SIZE);

  const rows: InlineButton[][] = pageItems.map((item) => [
    { text: item.name, callback_data: `${prefix}${item.id}` },
  ]);

  const nav: InlineButton[] = [];
  if (page > 0) nav.push({ text: "◀ Prev", callback_data: `${CB.MGT_PAGE_PREFIX}${page - 1}` });
  if (page < totalPages - 1)
    nav.push({ text: "Next ▶", callback_data: `${CB.MGT_PAGE_PREFIX}${page + 1}` });
  if (nav.length > 0) rows.push(nav);

  rows.push([{ text: "✕ Batal", callback_data: CB.MGT_CANCEL }]);
  return { inline_keyboard: rows };
}

export function manageConfirmDeleteKeyboard(name: string): { inline_keyboard: InlineButton[][] } {
  return {
    inline_keyboard: [
      [{ text: `🗑 Hapus "${name}"`, callback_data: CB.MGT_CONFIRM_DELETE }],
      [{ text: "✕ Batal", callback_data: CB.MGT_CANCEL }],
    ],
  };
}

export function categoryKeyboard(
  categories: { id: string; name: string }[],
  page = 0,
): { inline_keyboard: InlineButton[][] } {
  const pg = pageOf(categories, page);
  const buttons = pg.slice.map((c) => [{ text: c.name, callback_data: `cat:${c.id}` }]);
  const nav = pageNavRow(CB.CAT_PAGE_PREFIX, pg.page, pg.totalPages);
  if (nav) buttons.push(nav);
  buttons.push([{ text: "➕ Buat kategori baru", callback_data: CB.CAT_NEW }]);
  return { inline_keyboard: buttons };
}

export function tagsKeyboard(
  allTags: { id: string; name: string }[],
  selectedIds: string[],
  page = 0,
): { inline_keyboard: InlineButton[][] } {
  const pg = pageOf(allTags, page);
  const buttons = pg.slice.map((t) => {
    const selected = selectedIds.includes(t.id);
    return [{ text: `${selected ? "✅" : "☐"} #${t.name}`, callback_data: `tag:${t.id}` }];
  });
  const nav = pageNavRow(CB.TAG_PAGE_PREFIX, pg.page, pg.totalPages);
  if (nav) buttons.push(nav);
  buttons.push([{ text: "➕ Tambah tag baru", callback_data: CB.TAG_NEW }]);
  if (selectedIds.length > 0) {
    buttons.push([{ text: "✅ Konfirmasi tag", callback_data: CB.TAG_DONE }]);
  }
  return { inline_keyboard: buttons };
}

export function eventDateKeyboard(): { inline_keyboard: InlineButton[][] } {
  return {
    inline_keyboard: [
      [{ text: "📅 Pilih tanggal", callback_data: CB.DATE_PICK }],
      [{ text: "⏭ Lewati", callback_data: CB.DATE_SKIP }],
    ],
  };
}

export function browseCategoryKeyboard(
  categories: { id: string; name: string }[],
  opts?: { showSkipAll?: boolean },
  page = 0,
): { inline_keyboard: InlineButton[][] } {
  const pg = pageOf(categories, page);
  const buttons = pg.slice.map((c) => [
    { text: c.name, callback_data: `${CB.BCAT_PREFIX}${c.id}` },
  ]);
  const pagePrefix = `${CB.BCAT_PAGE_PREFIX}${opts?.showSkipAll ? "s" : "n"}:`;
  const nav = pageNavRow(pagePrefix, pg.page, pg.totalPages);
  if (nav) buttons.push(nav);
  if (opts?.showSkipAll) {
    buttons.push([{ text: "🔍 Semua kategori", callback_data: CB.BCAT_SKIP }]);
  }
  return { inline_keyboard: buttons };
}

export function browseTagsKeyboard(
  allTags: { id: string; name: string }[],
  selectedIds: string[],
  page = 0,
): { inline_keyboard: InlineButton[][] } {
  const pg = pageOf(allTags, page);
  const buttons = pg.slice.map((t) => {
    const selected = selectedIds.includes(t.id);
    return [
      { text: `${selected ? "✅" : "☐"} #${t.name}`, callback_data: `${CB.BTAG_PREFIX}${t.id}` },
    ];
  });
  const nav = pageNavRow(CB.BTAG_PAGE_PREFIX, pg.page, pg.totalPages);
  if (nav) buttons.push(nav);
  buttons.push([
    { text: "✅ Konfirmasi", callback_data: CB.BTAG_DONE },
    { text: "⏭ Lewati", callback_data: CB.BTAG_SKIP },
  ]);
  return { inline_keyboard: buttons };
}

export function browseNavKeyboard(
  index: number,
  total: number,
  opts:
    | { mode: "setfavorite"; isFavorite: boolean }
    | { mode: "search"; isSelected: boolean; selectedCount: number },
): { inline_keyboard: InlineButton[][] } {
  if (opts.mode === "setfavorite") {
    return {
      inline_keyboard: [
        [
          { text: index > 0 ? "◀" : "·", callback_data: index > 0 ? CB.BROWSE_PREV : CB.NOOP },
          { text: `${index + 1} / ${total}`, callback_data: CB.NOOP },
          {
            text: index < total - 1 ? "▶" : "·",
            callback_data: index < total - 1 ? CB.BROWSE_NEXT : CB.NOOP,
          },
        ],
        [
          {
            text: opts.isFavorite ? "★ Hapus Favorit" : "☆ Jadikan Favorit",
            callback_data: CB.BROWSE_FAV,
          },
        ],
        [{ text: "✕ Tutup", callback_data: CB.BROWSE_CLOSE }],
      ],
    };
  }

  // search mode: select + optional bulk download
  const bottomRow: InlineButton[] =
    opts.selectedCount > 0
      ? [
          {
            text: `⬇ Download (${opts.selectedCount})`,
            callback_data: CB.BROWSE_DOWNLOAD_SELECTED,
          },
          { text: "✕ Tutup", callback_data: CB.BROWSE_CLOSE },
        ]
      : [{ text: "✕ Tutup", callback_data: CB.BROWSE_CLOSE }];

  return {
    inline_keyboard: [
      [
        { text: index > 0 ? "◀" : "·", callback_data: index > 0 ? CB.BROWSE_PREV : CB.NOOP },
        { text: `${index + 1} / ${total}`, callback_data: CB.NOOP },
        {
          text: index < total - 1 ? "▶" : "·",
          callback_data: index < total - 1 ? CB.BROWSE_NEXT : CB.NOOP,
        },
      ],
      [{ text: opts.isSelected ? "☑ Dipilih" : "☐ Pilih", callback_data: CB.BROWSE_SELECT }],
      bottomRow,
    ],
  };
}

export function favoriteKeyboard(files: { id: string; fileName: string; isFavorite: boolean }[]): {
  inline_keyboard: InlineButton[][];
} {
  return {
    inline_keyboard: files.map((f) => [
      {
        text: `${f.isFavorite ? "★" : "☆"} ${f.fileName}`,
        callback_data: `${CB.FAV_PREFIX}${f.id}`,
      },
    ]),
  };
}

export function confirmKeyboard(): { inline_keyboard: InlineButton[][] } {
  return {
    inline_keyboard: [
      [{ text: "✅ Simpan", callback_data: CB.CONFIRM_SAVE }],
      [{ text: "✏️ Edit metadata", callback_data: CB.CONFIRM_EDIT }],
      [{ text: "❌ Batal", callback_data: CB.CONFIRM_CANCEL }],
    ],
  };
}
