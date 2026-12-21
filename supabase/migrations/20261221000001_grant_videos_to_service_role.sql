-- 이 프로젝트는 SQL로 만든 테이블에 Data API 역할 권한을 자동으로 주지 않는다.
-- Next.js 서버가 쓰는 secret 키(service_role)에만 필요한 권한을 준다. delete는 통합 테스트가 만든 행을 지우는 데 쓴다. anon, authenticated에는 주지 않는다.
grant select, insert, update, delete on table public.videos to service_role;
