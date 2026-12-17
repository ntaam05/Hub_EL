import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export function GET() {
  return NextResponse.json({ success: true, data: { status: "ok", serverTime: new Date().toISOString() } }, { headers: NO_STORE });
}

export function HEAD() {
  return new NextResponse(null, { status: 200, headers: NO_STORE });
}
