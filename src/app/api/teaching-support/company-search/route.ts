import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserProfile } from '@/lib/data';

export interface CompanySearchResult {
  id: string;
  name: string;
  address: string;
  phone: string;
  category: string;
}

export async function GET(request: NextRequest) {
  const profile = await getCurrentUserProfile();
  if (!profile || profile.role === 'student') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const query = (request.nextUrl.searchParams.get('query') || '').trim();
  if (!query) {
    return NextResponse.json({ configured: true, results: [] });
  }

  const apiKey = process.env.KAKAO_REST_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({
      configured: false,
      results: [],
      message: '.env.local에 KAKAO_REST_API_KEY를 설정하면 기관명으로 주소·연락처를 검색할 수 있습니다.',
    });
  }

  try {
    const res = await fetch(
      `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(query)}&size=10`,
      {
        headers: {
          Authorization: `KakaoAK ${apiKey}`,
        },
        cache: 'no-store',
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return NextResponse.json(
        {
          configured: true,
          results: [],
          error: `카카오 장소 검색 오류 (${res.status})`,
          detail: errText,
        },
        { status: 502 }
      );
    }

    const data = await res.json();
    const results: CompanySearchResult[] = (data.documents || []).map((doc: any) => ({
      id: String(doc.id || ''),
      name: String(doc.place_name || ''),
      address: String(doc.road_address_name || doc.address_name || ''),
      phone: String(doc.phone || ''),
      category: String(doc.category_group_name || doc.category_name || ''),
    }));

    return NextResponse.json({ configured: true, results });
  } catch (error: any) {
    return NextResponse.json(
      {
        configured: true,
        results: [],
        error: '장소 검색 서버에 연결하지 못했습니다.',
        detail: error?.message,
      },
      { status: 500 }
    );
  }
}
