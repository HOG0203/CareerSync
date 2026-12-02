# 주간교육활동 관리(Weekly Activities) 구현 계획서

## 1. 개요 및 목표
- **목적**: 기존 학교 인트라넷의 `주간교육활동 관리` 기능을 **CareerSync(Next.js 15 + Supabase)** 환경에 맞게 재구축하고, UI를 간소화·현대화하여 교직원 업무 효율을 높입니다.
- **참고 기준**:
  - 레이아웃 규칙: `PAGE_LAYOUT_RULES.md` **모드 C (단일 외부 스크롤)** 적용
  - 권한 체계: `src/lib/permissions.ts` (`admin`, `teacher` 허용 / `student` 차단 / 개별 커스텀 권한 연동)
  - 네비게이션: `src/components/dashboard/nav.tsx` (`교수학습지원` 그룹 하위 배치 권장)

---

## 2. 기존 레거시 분석 vs 개선안

| 구분 | 기존 레거시 | 개선안 (CareerSync 버전) |
| :--- | :--- | :--- |
| **부서 탐색** | 28개 부서 버튼이 3줄로 나열됨 | **`주간종합` 기본 뷰** + 상단 **부서 빠른 검색/필터 바**(전체·작성완료·미작성) |
| **작성 화면** | 별도 폼 전환 + `파일첨부 1/2/3` 6줄 나열 | 통합 목록에서 **`[작성/수정]` 클릭 시 편집 모달/드로어** 오픈 + **드래그&드롭 업로더** |
| **반복 업무** | 매주 새로 입력하거나 수동 복붙 | **`지난주 내용 불러오기`** 버튼 (급식지도 당번표 등 1클릭 복사) |
| **리치 에디터** | 구형 WYSIWYG (특수기호 호환 제약) | **Tiptap 모던 에디터** (표 삽입·행/열 편집, 서식, 복사-붙여넣기 호환) |
| **첨부파일** | 사진/자료 각 2MB, 구형 확장자 제한 | 사진(`jpg/png/webp/gif`)·자료(`hwp/hwpx/pdf/docx/xlsx/pptx`) **각 최대 3개, 10MB** + 이미지 라이트박스 |
| **PDF/인쇄** | 하단 입력창 4개 + PDF 내려받기 | **인쇄/PDF 미리보기 모달** (글자크기·상/좌/우 여백 실시간 반영 후 A4 출력) |
| **진행 현황** | 탭의 `✓` 표시로만 확인 | 상단 **작성 진행률 배지** (`예: 14 / 28개 부서 작성 완료`) 제공 |

---

## 3. 데이터베이스 및 Storage 설계 (Supabase)

### 3.1 신규 테이블 (`supabase/migrations/`)

1. **`weekly_activity_weeks`** (주차 마스터)
   - `id` (uuid, PK)
   - `title` (text) — 예: `2026년 11월 30일 ~ 2026년 12월 06일`
   - `start_date` (date, not null)
   - `end_date` (date, not null)
   - `life_goal` (text, default `''`) — 주간생활목표
   - `is_active` (boolean, default `false`) — 현재 활성 주간(`[★]`) 표시
   - `is_closed` (boolean, default `false`) — 마감 여부 (`true`일 때 수정/삭제 차단)
   - `created_by` (uuid, nullable)
   - `created_at` (timestamptz)

2. **`weekly_activity_departments`** (부서 마스터)
   - `id` (uuid, PK)
   - `name` (text, unique, not null)
   - `sort_order` (integer, not null)
   - `is_active` (boolean, default `true`)
   - **초기 시드 (28개 부서/학과/실)**:
     `교무기획부`, `산학협력부`, `교육연구부`, `교육과정부`, `생활안전부`, `전문교육부`, `방과후학교부`, `인성학부모부`, `환경예술부`, `정보과학부`, `체육보건부`, `진로상담부`, `학교발전부`, `금형도제부`, `학년부`, `자동화기계과`, `친환경자동차과`, `스마트전기과`, `스마트공간과`, `바이오화학과`, `스마트융합섬유과`, `행정실`, `학습도움실`, `음악실`, `영양사실`, `인쇄실`, `군특성화부`, `미래직업교육부`

3. **`weekly_activity_entries`** (부서별 주간 전달사항)
   - `id` (uuid, PK)
   - `week_id` (uuid, FK → `weekly_activity_weeks.id` ON DELETE CASCADE)
   - `department_id` (uuid, FK → `weekly_activity_departments.id` ON DELETE CASCADE)
   - `content_html` (text, default `''`)
   - `updated_by` (uuid, nullable)
   - `updated_by_name` (text, nullable)
   - `updated_at` (timestamptz, default `now()`)
   - 제약조건: `UNIQUE(week_id, department_id)`

4. **`weekly_activity_attachments`** (첨부파일 메타데이터)
   - `id` (uuid, PK)
   - `entry_id` (uuid, FK → `weekly_activity_entries.id` ON DELETE CASCADE)
   - `kind` (text, check `'photo' | 'doc'`)
   - `file_name` (text, not null)
   - `storage_path` (text, not null)
   - `file_size` (bigint, not null)
   - `mime_type` (text, not null)
   - `sort_order` (integer, default `0`)
   - `created_at` (timestamptz, default `now()`)

### 3.2 RLS (Row Level Security) 및 Storage
- **RLS**: `profiles` 기준 `admin`, `teacher`, **`staff`** 역할(행정실·영양사실·인쇄실 등 포함) 모두 조회·작성·수정 허용 (`student` 접근 불가). 마감(`is_closed = true`) 시 수정·삭제는 서버 액션에서 이중 검증.
- **활성 주차 단일성 보장**: `weekly_activity_weeks`에 Partial Unique Index (`WHERE is_active = true`)를 두어 동시에 2개 이상이 `[★]` 활성 주차가 되지 않도록 DB 레벨에서 보장.
- **Storage 버킷**: `weekly-activity-files` 생성
  - **업로드 방식 (중요)**: Next.js Server Action(기본 1MB) 및 Vercel 페이로드(4.5MB) 제한을 회피하기 위해 **Signed Upload URL** 방식 사용 (서버 액션에서 권한·확장자·크기 검증 후 서명 URL 발급 → 클라이언트에서 Storage 직접 업로드 → DB 메타데이터만 저장).
  - **이미지 렌더링**: `next.config.ts`의 `images.remotePatterns`에 Supabase 도메인이 없고 `@media print` 인쇄 호환성도 확보해야 하므로, 첨부 사진 썸네일·라이트박스·인쇄 뷰는 `next/image` 대신 일반 `<img>` 태그로 Signed URL 렌더링.
  - **경로 규칙**: 한글 파일명 인코딩 오류 방지를 위해 Storage 키는 `{week_id}/{department_id}/{kind}/{uuid}.{ext}`로 저장하고, 원본 파일명은 `weekly_activity_attachments.file_name`에 보관.
  - 파일 삭제 시 DB 레코드와 Storage 객체 동시 삭제.

---

## 4. 누락 방지 및 핵심 보완 설계 (Edge Cases)

1. **기존 프로젝트 권한·메뉴 연동 2중 체크**:
   - `src/components/dashboard/nav.tsx`: `defaultStaffGroups`와 `fullStaffGroups` **두 배열 모두**에 메뉴 추가.
   - `src/app/(dashboard)/admin/users/user-permissions-modal.tsx`: 커스텀 권한 UI 목록 및 기본 `routes` 배열에도 `/teaching-support/weekly-activities` 추가 (미추가 시 개별 권한이 설정된 사용자가 접근 불가).
2. **동시 수정 충돌 방지 (Optimistic Locking)**:
   - 같은 부서 내 복수 교사가 동시에 편집 후 저장 시 덮어쓰기 방지를 위해 `expected_updated_at`을 비교하여, 그사이 변경되었으면 경고 후 재확인/새로고침 유도.
3. **빈 에디터 내용 판별 (`<p></p>` 오인 방지)**:
   - Tiptap에서 내용을 모두 지우면 `<p></p>`가 남으므로, HTML 태그 제거 후 텍스트가 비어 있고 `<img>`/`<table>`도 없으면 "미작성"으로 처리(또는 엔트리 초기화).
   - 본문 에디터 내 Base64 이미지 붙여넣기는 DB 비대화를 유발하므로 차단하고 `전달사진` 업로더 사용 유도.
4. **부서 마스터 관리 & 소프트 삭제**:
   - 관리자용 **부서 관리 모달** 제공 (부서 추가, 이름 수정, 정렬 순서 변경). 과거 주차 데이터 보존을 위해 삭제 대신 `is_active = false` 소프트 비활성화 적용.
5. **내 부서 즐겨찾기(핀 고정)**:
   - 28개 부서 중 본인 소속 부서를 상단에 고정(`localStorage` 저장)하여 매주 즉시 작성 가능.
6. **A4 인쇄/PDF 전용 레이아웃 보완**:
   - 대시보드 사이드바·헤더가 인쇄되지 않도록 전용 인쇄 영역(`hidden print:block`) 분리.
   - `tr { break-inside: avoid; }`, `thead { display: table-header-group; }` 적용으로 테이블 행 잘림 방지 + **세로/가로 방향** 및 **사진 포함 여부** 토글 제공.

---

## 5. 화면 및 컴포넌트 구조

### 5.1 라우트 및 파일 구성
```text
src/app/(dashboard)/teaching-support/weekly-activities/
├── page.tsx                        # 서버 컴포넌트 (권한 체크 및 초기 데이터 패칭)
├── actions.ts                      # Server Actions (주차/생활목표/전달사항/복사/파일 CRUD)
├── weekly-activities-client.tsx    # 메인 클라이언트 뷰 (모드 C 레이아웃)
├── department-editor-dialog.tsx    # 부서별 작성·수정 모달/드로어
├── rich-text-editor.tsx            # Tiptap 기반 표/서식 에디터
├── attachment-uploader.tsx         # 사진/자료 드래그&드롭 업로더
└── print-preview-dialog.tsx        # 글자크기·여백 조절 및 A4 인쇄/PDF 모달
```

### 5.2 주요 UI 흐름
1. **상단 컨트롤 바**:
   - 주차 선택 드롭다운 (`[★] 현재 주간`, `[마감]` 배지 표시)
   - `미작성 부서 포함` 스위치
   - 작성 진행률 배지 (`예: 14 / 28개 부서 완료`)
   - (관리자) `새 주간 추가` / `마감 처리` 버튼
   - `인쇄 / PDF 저장` 버튼
2. **주간생활목표 카드**:
   - 상단 컴팩트 배너 형태, 수정 권한 보유 시 인라인 편집 및 `[저장]` 지원.
3. **주간종합 뷰 (메인)**:
   - 빠른 필터 바: `전체` / `작성완료` / `미작성` 필터 칩 + 부서명 검색 입력
   - 데스크톱: 4열 테이블 (`부서` | `전달사항` + 최근 작성자·일시 | `전달사진` 썸네일 | `전달자료` 다운로드) + 행별 `[작성/수정]` 버튼
   - 모바일: 부서별 카드 리스트로 반응형 전환
4. **부서별 편집 모달 (`department-editor-dialog.tsx`)**:
   - 상단: 대상 부서명 + **`지난주 내용 불러오기`** 버튼
   - 본문: Tiptap 에디터 (제목/문단, 굵게/기울임, 글자색/배경색, 글머리/번호 목록, **표 삽입 및 행·열 추가/삭제**)
   - 첨부: 사진(최대 3개, 썸네일 미리보기) + 자료(최대 3개, 확장자/용량 검증)
   - 하단: `[내용 비우기]` / `[저장]`

---

## 6. 단계별 작업 체크리스트

- [ ] **Phase 1. 패키지 & DB 준비**
  - [ ] Tiptap 관련 패키지 및 `isomorphic-dompurify` 설치
  - [ ] `supabase/migrations/` SQL 작성 및 적용 (테이블 4종 + Partial Unique Index + 28개 부서 시드 + RLS + Storage 버킷)
- [ ] **Phase 2. 백엔드 Server Actions 구현**
  - [ ] 주차 조회/생성(이번 주 자동 세팅 포함)/마감 토글/생활목표 저장 액션
  - [ ] 부서 마스터 관리(추가/수정/순서/비활성화) 액션
  - [ ] 부서 전달사항 저장(`expected_updated_at` 충돌 체크)·삭제 및 지난주 내용 복사 액션
  - [ ] Signed Upload URL 발급 + 메타데이터 저장 + Storage 삭제 액션
  - [ ] HTML Sanitize, 빈 내용(`<p></p>`) 정제 및 마감 상태 서버 검증 로직 적용
- [ ] **Phase 3. 프론트엔드 UI 구현**
  - [ ] `page.tsx` 권한 체크 (`checkTeachingSupportPermission`) 및 초기 데이터 로드
  - [ ] `weekly-activities-client.tsx` (컨트롤 바, 생활목표, 내 부서 즐겨찾기, 부서 필터, 주간종합 테이블/모바일 카드)
  - [ ] `rich-text-editor.tsx` (표 기능 포함, Base64 이미지 붙여넣기 차단) & `attachment-uploader.tsx` & `department-editor-dialog.tsx`
  - [ ] `print-preview-dialog.tsx` (`@media print` 동적 글자크기·여백·방향·사진포함 적용)
- [ ] **Phase 4. 메뉴·권한 연동 및 검증**
  - [ ] `src/components/dashboard/nav.tsx` (`defaultStaffGroups`, `fullStaffGroups` 모두) 메뉴 추가
  - [ ] `src/app/(dashboard)/admin/users/user-permissions-modal.tsx` 메뉴/라우트 목록 동기화
  - [ ] `npm run typecheck` 및 `npm run lint` 통과 확인
  - [ ] 작성·표 삽입·Signed URL 파일 첨부/삭제·동시수정 충돌·지난주 복사·마감 잠금·PDF 인쇄 시나리오 검증

---

## 7. 확정된 정책
1. **작성 권한 범위**: 모든 교직원(`admin`, `teacher`, `staff`)이 부서를 선택해 전달사항 작성·수정 가능 (`student` 차단). 주차 생성·마감(`is_closed`), 주간생활목표 관리, 부서 마스터 관리는 `admin` 전용.
2. **사이드바 메뉴 위치**: `교수학습지원` 그룹 **최상단**에 `주간교육활동`(`/teaching-support/weekly-activities`) 배치.
