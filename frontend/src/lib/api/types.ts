export type FileInfo = {
	id: string;
	fileName: string;
	fileType: string | null;
	mimeType: string | null;
	fileSize: number;
	categoryId: string | null;
	caption: string | null;
	eventDate: string | null;
	isFavorite: boolean;
	createdAt: string;
};

export type FileDetail = FileInfo & {
	tags: { id: string; name: string }[];
};

export type CategoryInfo = { id: string; name: string; fileCount: number };
export type TagInfo = { id: string; name: string; fileCount: number };

export type Stats = {
	totalFiles: number;
	totalCategories: number;
	totalTags: number;
	byFileType: { fileType: string; count: number }[];
	last7Days: number;
	last30Days: number;
};
