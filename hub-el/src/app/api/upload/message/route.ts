import { NextResponse } from "next/server";
import { handleChatUploadRequest } from "@/lib/chat-upload-request";

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    return await handleChatUploadRequest(request, {
      allowCookieSession: true,
      successStatus: 200,
      errorFormat: "string",
    });
  } catch (error: unknown) {
    console.error("LỖI UPLOAD ẢNH:", error);
    return NextResponse.json(
      { success: false, error: "Lỗi hệ thống khi lưu ảnh" },
      { status: 500 }
    );
  }
}
