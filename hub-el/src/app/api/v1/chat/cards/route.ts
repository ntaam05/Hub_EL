import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getOwnedWikiCardsService } from "@/services/chat.service";

export async function GET(req: Request) {
  const auth = await authenticateActiveApiRequest(req);
  if (auth.errorResponse) return auth.errorResponse;

  const result = await getOwnedWikiCardsService(auth.userId);
  return NextResponse.json(result, {
    status: result.statusCode || (result.success ? 200 : 400),
  });
}

