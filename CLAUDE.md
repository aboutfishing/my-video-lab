# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 서비스 개요

어바웃피싱(회사 업무) 내부 테스트용 동영상 서비스. 사용자가 웹에서 동영상을 올리고, 변환이 끝나면 목록에서 골라 재생한다.

**내부 테스트용이다.** 로그인 없이 누구나 접근하고 dev 환경만 쓴다. 운영 수준의 보안, 확장성, 예외 처리를 넣지 말고 스펙에 적힌 만큼만 단순하게 만든다.

- 웹: Next.js (App Router), Vercel에 배포
- DB: Supabase. 영상 목록과 변환 상태만 저장한다. 영상 파일은 Supabase에 두지 않는다.
- 업로드와 변환은 이 저장소에서 구현하지 않고 기존 회사 시스템을 쓴다.
  - 업로드: `aboutfishing-api`(dev-api.aboutfishing.kr)의 `POST /upload-direct-session`, `POST /upload-direct-complete`. 브라우저가 GCS resumable 세션 URL로 직접 올린다.
  - 변환: `aboutfishing-batch-jobs`의 `handler-trigger-transcode-video`와 `job-transcode-video`. `uploads/direct/`에 원본이 올라오면 자동으로 HLS, 썸네일, 미리보기를 만든다. 변환이 끝나면 잡이 이 앱의 `/api/transcode/callback`을 호출해 성공·실패를 알린다 (잡 쪽 수정 필요, `overview.md` 5장).
  - 브라우저는 10초 폴링으로 Supabase의 상태를 조회한다.
  - 두 저장소는 `~/Workspace/aboutfishing-api`, `~/Workspace/aboutfishing-batch-jobs`에 있다. 동작을 확인할 때는 그쪽 코드와 SPEC.md를 읽는다.

## 스펙

스펙은 `docs/specs/`에 있다. 구현 전에 해당 스펙을 읽고, 스펙과 다르게 구현해야 하면 스펙을 먼저 고친다.

- `overview.md`: 전체 흐름, 데이터 모델, 파일 주소 규칙, 변환 callback 규격, 환경변수
- `upload.md`: 업로드 페이지
- `player.md`: 영상 목록, 재생 페이지, 변환 상태 확인

확정되지 않은 내용은 각 스펙의 "확인 필요"에 적는다.
