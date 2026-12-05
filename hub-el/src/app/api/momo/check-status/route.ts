import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: "Endpoint kiểm tra thanh toán cũ đã ngừng hỗ trợ. Vui lòng sử dụng luồng cửa hàng chính thức.",
    },
    { status: 410 }
  );
}
