export const MISSING_CARD_DESCRIPTION = "Chưa có mô tả cho thẻ này.";

export interface WikiCardDescriptionSource {
  contentText?: string | null;
  chunkData?: string | null;
}

/**
 * Chuẩn hóa mô tả thẻ Wiki từ contentText hoặc phần tử hợp lệ đầu tiên của chunkData.
 */
export function resolveWikiCardDescription(
  card?: WikiCardDescriptionSource | null
): string | null {
  if (typeof card?.contentText === "string" && card.contentText.trim().length > 0) {
    return card.contentText.trim();
  }

  if (typeof card?.chunkData === "string" && card.chunkData.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(card.chunkData);
      if (Array.isArray(parsed)) {
        const firstValid = parsed.find(
          (item): item is string => typeof item === "string" && item.trim().length > 0
        );
        if (firstValid) {
          return firstValid.trim();
        }
      }
    } catch {
      /* ignore malformed json */
    }
  }

  return null;
}

/**
 * Trả về mô tả hiển thị cho thẻ Wiki, dùng fallback tĩnh khi dữ liệu thực sự trống.
 */
export function getDisplayWikiCardDescription(
  card?: WikiCardDescriptionSource | null
): string {
  return resolveWikiCardDescription(card) ?? MISSING_CARD_DESCRIPTION;
}
