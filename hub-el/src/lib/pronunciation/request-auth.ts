import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { requireActiveUserAction } from "@/lib/auth-guard";

export type PronunciationAuthResult =
  | { userId: string; errorResponse: null }
  | { userId: null; errorResponse: NextResponse };

/**
 * Authenticates requests from either Mobile Bearer JWT clients (`Authorization: Bearer ...`)
 * or Web NextAuth Cookie Sessions, confirming the account exists and is active.
 */
export async function authenticatePronunciationRequest(
  request: Request
): Promise<PronunciationAuthResult> {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.trim().length > 0) {
    const apiAuth = await authenticateActiveApiRequest(request);
    if (apiAuth.errorResponse) {
      return { userId: null, errorResponse: apiAuth.errorResponse };
    }
    return { userId: apiAuth.userId, errorResponse: null };
  }

  const sessionGuard = await requireActiveUserAction();
  if (!sessionGuard.ok) {
    return {
      userId: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: {
            code: sessionGuard.code || "UNAUTHORIZED",
            message: sessionGuard.error,
          },
        },
        { status: sessionGuard.code === "FORBIDDEN" ? 403 : 401 }
      ),
    };
  }

  return { userId: sessionGuard.userId, errorResponse: null };
}
