import { NextResponse } from "next/server";
import { handleChatUploadRequest } from "@/lib/chat-upload-request";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    return await handleChatUploadRequest(req, {
      allowCookieSession: false,
      successStatus: 201,
      errorFormat: "v1",
    });
  } catch (error: unknown) {
    console.error("POST /api/v1/chat/upload Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: { code: "SERVER_ERROR", message: "Lỗi hệ thống khi lưu ảnh" },
      },
      { status: 500 }
    );
  }
}
