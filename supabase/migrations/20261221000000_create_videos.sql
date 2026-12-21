-- videos: 영상 목록과 변환 상태 (docs/specs/overview.md 2장)
create table public.videos (
  id                 uuid primary key,                -- objectPath의 파일명 UUID
  original_path      text not null unique,            -- 숨김. 세션 응답 objectPath
  original_url       text not null unique,            -- 숨김. 세션 응답 url, callback source와 비교
  title              text not null,
  original_file_name text not null,
  content_type       text not null,
  size_bytes         bigint not null,
  duration_sec       numeric,
  status             text not null
    check (status in ('uploading', 'processing', 'ready', 'failed')),
  playlist_url       text,
  thumbnail_url      text,
  preview_url        text,
  error_message      text,
  created_at         timestamptz not null default now(),
  uploaded_at        timestamptz,
  finished_at        timestamptz
);

-- 목록은 최신순
create index videos_created_at_idx on public.videos (created_at desc);

-- RLS는 켜고 정책은 두지 않는다. Next.js 서버만 secret 키로 접근한다.
alter table public.videos enable row level security;
