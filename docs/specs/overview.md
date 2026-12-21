# 전체 구조

> 내부 테스트용이다. dev 환경(dev-api, dev 버킷)만 쓰고, 로그인 없이 누구나 접근한다. 운영 수준의 보안·확장성은 고려하지 않는다.

## 1. 흐름

```
브라우저 ──(1) 세션 요청──▶ Next.js API ──▶ dev-api /upload-direct-session
   │                          └─ Supabase videos 행 생성 (uploading)
   ├──(2) 파일 PUT (조각 업로드)──▶ GCS uploadUrl (dev-images-v2-aboutfishing-kr)
   │                                   └─ 업로드 이벤트 → handler-trigger-transcode-video → job-transcode-video
   ├──(3) 완료 요청──▶ Next.js API ──▶ dev-api /upload-direct-complete
   │                          └─ 상태 processing
   │                                              job-transcode-video ──(4) callback──▶ Next.js API
   │                                                                          └─ 상태 ready / failed
   └──(5) 10초마다 상태 조회 (폴링)──▶ Next.js API ──▶ Supabase
                                   └─ ready면 dev-image.aboutfishing.kr의 HLS를 hls.js로 재생
```

- dev-api 호출은 모두 Next.js 서버(Route Handler)를 거친다. `X-AF-API-KEY`를 브라우저에 노출하지 않기 위해서다.
- 파일 바이트는 Next.js를 거치지 않는다. Vercel 함수의 요청 크기 제한을 피하기 위해서다.
- 변환 결과는 `job-transcode-video`가 callback으로 알려준다 (5장). 이 저장소 밖의 수정이 필요하다.

## 2. 데이터 모델 (Supabase)

테이블 `videos`

| 컬럼                 | 타입                   | 설명                                                                                                                              |
| -------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `id`                 | uuid, PK               | `objectPath`의 파일명 UUID를 그대로 쓴다                                                                                          |
| `original_path`      | text, unique, **숨김** | 원본의 버킷 안 전체 경로. 예: `uploads/direct/2026/12/16/{uuid}.mov`. 서버 안에서만 쓴다 (2.1)                                    |
| `title`              | text                   | 사용자가 입력한 제목. 비우면 원본 파일명                                                                                          |
| `original_file_name` | text                   |                                                                                                                                   |
| `content_type`       | text                   |                                                                                                                                   |
| `size_bytes`         | bigint                 |                                                                                                                                   |
| `duration_sec`       | numeric, null 허용     | 브라우저에서 읽은 길이. 읽지 못하면 null                                                                                          |
| `status`             | text                   | `uploading` / `processing` / `ready` / `failed`                                                                                   |
| `playlist_path`      | text, null 허용        | 재생 주소(HLS `master.m3u8`)의 버킷 안 전체 경로. 예: `uploads/direct/2026/12/16/{uuid}_hls/master.m3u8`. 성공 callback이 보낸 값 |
| `thumbnail_path`     | text, null 허용        | 썸네일의 버킷 안 전체 경로. 예: `uploads/direct/2026/12/16/{uuid}_thumbnail.jpg`. 성공 callback이 보낸 값                         |
| `preview_path`       | text, null 허용        | 미리보기의 버킷 안 전체 경로. 예: `uploads/direct/2026/12/16/{uuid}_preview.mp4`. 성공 callback이 보낸 값                         |
| `error_message`      | text, null 허용        | callback이 보낸 실패 사유                                                                                                         |
| `created_at`         | timestamptz            | 기본값 `now()`                                                                                                                    |
| `uploaded_at`        | timestamptz            | complete 성공 시각                                                                                                                |
| `finished_at`        | timestamptz            | callback을 받은 시각 (성공·실패 모두)                                                                                             |

- 접근: Next.js 서버에서만 secret 키(`sb_secret_...`)로 읽고 쓴다. RLS는 켜고 정책은 두지 않는다 (브라우저에서 직접 접근 불가).
- 경로는 `MEDIA_HOST`를 붙이지 않은 버킷 안 전체 경로로 저장한다. 호스트가 바뀌어도 데이터를 고치지 않기 위해서다 (3장).

### 2.1 숨김 필드

- `original_path`는 브라우저로 보내지 않는다. 페이지, API 응답, 클라이언트 컴포넌트 props 어디에도 넣지 않는다. Supabase에서 읽을 때 필요한 컬럼만 고르고 (`select *` 금지), 응답은 화면에 필요한 필드만 담은 객체로 만든다.
- 쓰는 곳은 서버뿐이다: `/upload-direct-complete` 호출, callback의 행 찾기와 경로 검사.
- 이유: 원본이 결과물과 같은 공개 버킷에 있어 경로를 알면 원본을 내려받을 수 있다. 다만 결과물 경로에 같은 UUID가 보이므로 확장자만 맞히면 찾을 수 있다. 내부 테스트용이라 이 정도로 둔다.

## 3. 파일 주소 규칙

경로는 모두 성공 callback이 보낸 값이다. 실제 파일 이름은 `job-transcode-video` 스펙 6장의 규칙(`{uuid}_hls/master.m3u8`, `{uuid}_thumbnail.jpg`, `{uuid}_preview.mp4`)을 따르지만, 이 앱은 그 규칙으로 주소를 계산하지 않는다.

| 파일                    | 주소                            |
| ----------------------- | ------------------------------- |
| 재생 (HLS)              | `{MEDIA_HOST}/{playlist_path}`  |
| 썸네일                  | `{MEDIA_HOST}/{thumbnail_path}` |
| 미리보기 (무음 3초 mp4) | `{MEDIA_HOST}/{preview_path}`   |

- 경로 필드가 null이면 해당 주소는 없다 (썸네일 대신 자리표시자, 미리보기 재생 안 함).

## 4. 상태 전이

| 상태         | 바뀌는 시점                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `uploading`  | 세션 발급 직후 행 생성                                                                                                               |
| `processing` | `/upload-direct-complete` 성공. 지금이 `uploading`일 때만 바꾼다                                                                     |
| `ready`      | 성공 callback 수신                                                                                                                   |
| `failed`     | 실패 callback 수신, complete가 400으로 실패(형식·크기 위반으로 파일 삭제됨), 또는 `processing`이 된 지 40분이 지나도 callback이 없음 |

- 40분 기준은 잡이 메모리 부족이나 타임아웃(30분)으로 죽어 callback을 보내지 못한 경우를 위한 것이다. 상태 조회 API가 조회할 때 판단한다.
- callback이 complete보다 먼저 오면 (`uploading` 상태) 그대로 `ready`/`failed`로 바꾼다. 변환에 수 분이 걸려 거의 없겠지만 순서를 강제하지 않는다. 뒤늦은 complete는 상태를 되돌리지 않는다 (`processing`으로는 `uploading`에서만 바뀐다).
- 40분 시간 초과로 `failed`가 된 뒤 callback이 오면 callback 값으로 바꾼다 (잡이 늦게 끝난 경우).
- `uploading`에서 멈춘 행(브라우저를 닫음 등)은 정리하지 않는다.

## 5. 변환 결과 callback

`job-transcode-video`가 변환을 마치면 (성공이든 실패든) 호출한다.

### `POST /api/transcode/callback`

- 헤더: `X-Callback-Secret: {TRANSCODE_CALLBACK_SECRET}`. 다르면 401. 누구나 접근하는 테스트 서비스지만 상태를 아무나 바꾸지 못하게 하는 최소한의 장치다.
- 요청:

```json
{
  "sourcePath": "gs://dev-images-v2-aboutfishing-kr/uploads/direct/2026/12/16/{uuid}.mov",
  "status": "succeeded",
  "playlistPath": "gs://dev-images-v2-aboutfishing-kr/uploads/direct/2026/12/16/{uuid}_hls/master.m3u8",
  "thumbnailPath": "gs://dev-images-v2-aboutfishing-kr/uploads/direct/2026/12/16/{uuid}_thumbnail.jpg",
  "previewPath": "gs://dev-images-v2-aboutfishing-kr/uploads/direct/2026/12/16/{uuid}_preview.mp4",
  "error": null
}
```

| 필드            | 설명                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| `sourcePath`    | 잡이 받은 `SOURCE_PATH` 그대로                                                                             |
| `status`        | `succeeded` / `failed`                                                                                     |
| `playlistPath`  | 재생 주소(`master.m3u8`) 전체 경로. `sourcePath`와 같은 `gs://{버킷}/...` 형식. 성공이면 필수, 실패면 null |
| `thumbnailPath` | 썸네일 전체 경로. `sourcePath`와 같은 `gs://{버킷}/...` 형식. 성공이면 필수, 실패면 null                   |
| `previewPath`   | 미리보기 전체 경로. 형식은 `thumbnailPath`와 같다. 성공이면 필수, 실패면 null                              |
| `error`         | 실패일 때 사유 한 줄 (예: `duration exceeds 181s`). 성공이면 null                                          |

- 처리 순서:
  1. 시크릿 헤더 확인. 다르면 401.
  2. `sourcePath`가 `gs://{버킷}/{경로}` 형식이 아니거나 `status`가 `succeeded`/`failed`가 아니면 400.
  3. `sourcePath`에서 `gs://{버킷}/`을 뗀 경로로 `videos.original_path`를 찾는다. 행이 없으면 (이 앱이 아닌 곳에서 올린 영상도 같은 잡을 탄다) 여기서 200 `{ ok: true, ignored: true }`로 끝낸다. 다른 버킷의 callback도 이 단계에서 끝나므로 400을 받지 않는다. 잡이 다시 보내지 않게 하기 위해서다.
  4. 성공이면 세 경로를 검사한다. 비어 있거나, 버킷이 `sourcePath`와 다르거나, 원본과 같은 디렉토리(`uploads/direct/{yyyy}/{mm}/{dd}/`)로 시작하지 않으면 400. 엉뚱한 파일을 가리키지 못하게 한다.
  5. 상태, `playlist_path`, `thumbnail_path`, `preview_path`, `error_message`, `finished_at`을 기록한다. 경로는 `gs://{버킷}/`을 떼고 저장한다. 실패면 세 경로를 null로 둔다.
- 응답: 200 `{ ok: true }`.
- 같은 영상의 callback이 여러 번 와도 마지막 값으로 덮어쓴다 (테스트 중 잡을 수동으로 다시 실행하는 경우).

### 잡 쪽 변경 (aboutfishing-batch-jobs/job-transcode-video)

- 환경변수 `TRANSCODE_CALLBACK_URL`, `TRANSCODE_CALLBACK_SECRET` 추가. `TRANSCODE_CALLBACK_URL`이 비어 있으면 callback을 보내지 않는다 (기존 동작 유지).
- 성공: `master.m3u8` 업로드가 끝난 뒤 보낸다. 실제로 올린 재생 주소·썸네일·미리보기의 전체 경로(`gs://{버킷}/{dir}/{name}_hls/master.m3u8`, `gs://{버킷}/{dir}/{name}_thumbnail.jpg`, `gs://{버킷}/{dir}/{name}_preview.mp4`)를 함께 보낸다.
- 실패: 입력 검사 실패, ffmpeg 실패, 업로드 실패 등 잡이 실패로 끝나는 모든 경우에 보낸다.
- 전송 실패(네트워크 오류, 5xx)는 1초, 2초, 4초 간격으로 최대 3번 다시 보낸다. 그래도 실패하면 로그만 남기고, callback 실패 때문에 잡 결과를 바꾸지 않는다.
- 타임아웃 10초.

## 6. 환경변수

Vercel:

| 이름                        | 값 (dev)                            |
| --------------------------- | ----------------------------------- |
| `AF_API_BASE_URL`           | `https://dev-api.aboutfishing.kr`   |
| `AF_API_KEY`                | dev-api의 `X-AF-API-KEY`            |
| `MEDIA_HOST`                | `https://dev-image.aboutfishing.kr` |
| `SUPABASE_URL`              | Supabase 프로젝트 주소              |
| `SUPABASE_SECRET_KEY`       | Supabase secret 키 (`sb_secret_...`) |
| `TRANSCODE_CALLBACK_SECRET` | 임의 문자열. 잡과 같은 값           |

- 모두 서버 전용이다. `NEXT_PUBLIC_` 접두어를 붙이지 않는다.
- `SUPABASE_URL`, `SUPABASE_SECRET_KEY`는 Vercel Marketplace의 Supabase 연동을 쓰면 자동으로 들어간다. 이때 함께 들어가는 `NEXT_PUBLIC_SUPABASE_*`, `POSTGRES_*` 등은 쓰지 않는다. 브라우저는 Supabase에 직접 접근하지 않는다.
- 예전 `service_role` 키(`SUPABASE_SERVICE_ROLE_KEY`)는 Supabase가 레거시로 분류했으므로 쓰지 않는다.
- 나머지는 Vercel 프로젝트 설정의 Environment Variables에 직접 넣는다. Production과 Preview에 같은 값을 넣는다 (dev 환경 하나만 쓴다).

`job-transcode-video` (Cloud Run Job):

| 이름                        | 값                                                  |
| --------------------------- | --------------------------------------------------- |
| `TRANSCODE_CALLBACK_URL`    | `https://{Vercel 배포 주소}/api/transcode/callback` |
| `TRANSCODE_CALLBACK_SECRET` | Vercel과 같은 값                                    |

## 7. 확인 필요

- [ ] `aboutfishing-batch-jobs/job-transcode-video/SPEC.md`에 5장의 callback 규격을 아직 반영하지 않았다. 잡에 callback이 들어가기 전에는 모든 영상이 40분 뒤 `failed`가 된다.

- [ ] dev-api를 Next.js 서버가 대신 호출해도 브라우저 업로드가 되는지 (`upload.md` 6장 "Origin 전달").
- [ ] `dev-image.aboutfishing.kr`이 GCS 버킷 CORS(`cors.json`, origin `*`, GET)를 그대로 내주는지. hls.js가 `.m3u8`, `.ts`를 XHR로 받으므로 CORS가 없으면 재생되지 않는다.
- [ ] 잡은 dev, 운영 버킷이 같이 쓴다 (`job-all-transcode-video`). callback URL이 하나뿐이라 운영 버킷 영상의 callback도 이 앱으로 온다. 행이 없어 무시되므로 테스트 단계에서는 그대로 둔다.
