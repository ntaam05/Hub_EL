import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getChatHistoryService } from "@/services/chat.service";

export async function GET(req: Request) {
  const auth = await authenticateActiveApiRequest(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(req.url);
  const targetId = searchParams.get("targetId");
  const isGroup = searchParams.get("isGroup") === "true";

  if (!targetId) {
    return NextResponse.json(
      { success: false, error: "Thiếu targetId trong query parameters" },
      { status: 400 }
    );
  }

  const limitParam = searchParams.get("limit") || searchParams.get("take");
  const beforeIdParam = searchParams.get("beforeId");
  const beforeParam = searchParams.get("before");
  const skipParam = searchParams.get("skip");

  const parseOptionalInt = (raw: string | null, name: string, min: number) => {
    if (raw === null || raw.trim() === "") return { ok: true as const, value: undefined };
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < min) {
      return {
        ok: false as const,
        error: `Tham số '${name}' không hợp lệ (phải là số nguyên >= ${min}).`,
      };
    }
    return { ok: true as const, value: parsed };
  };

  const parsedLimit = parseOptionalInt(limitParam, "limit", 1);
  if (!parsedLimit.ok) {
    return NextResponse.json({ success: false, error: parsedLimit.error }, { status: 400 });
  }
  const parsedBeforeId = parseOptionalInt(beforeIdParam, "beforeId", 1);
  if (!parsedBeforeId.ok) {
    return NextResponse.json({ success: false, error: parsedBeforeId.error }, { status: 400 });
  }
  const parsedSkip = parseOptionalInt(skipParam, "skip", 0);
  if (!parsedSkip.ok) {
    return NextResponse.json({ success: false, error: parsedSkip.error }, { status: 400 });
  }

  const result = await getChatHistoryService(auth.userId, targetId, isGroup, {
    limit: parsedLimit.value,
    beforeId: parsedBeforeId.value,
    before: beforeParam || undefined,
    skip: parsedSkip.value,
  });

  return NextResponse.json(result, { status: result.statusCode || (result.success ? 200 : 400) });
}
