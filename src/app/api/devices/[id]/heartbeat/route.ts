import { NextRequest, NextResponse } from 'next/server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await request.json();
  console.log('[Mock] Heartbeat from device', id, ':', JSON.stringify(body));
  return NextResponse.json({ success: true });
}
