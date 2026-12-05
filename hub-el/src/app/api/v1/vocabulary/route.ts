// src/app/api/v1/vocabulary/route.ts
import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getUserVocabularyService } from "@/services/vocabulary.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const url = new URL(req.url);
    const search = url.searchParams.get("search") || undefined;
    const language = url.searchParams.get("language") || undefined;
    const sort = (url.searchParams.get("sort") as "asc" | "desc") || "asc";
    const parsedPage = Number.parseInt(url.searchParams.get("page") || "1", 10);
    const parsedLimit = Number.parseInt(url.searchParams.get("limit") || "50", 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(1000, parsedLimit)
      : 50;

    const res = await getUserVocabularyService(auth.userId, {
      search,
      language,
      sort,
      page,
      limit,
    });

    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      data: res.data,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi máy chủ khi tải từ vựng." },
      { status: 500 }
    );
  }
}

