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
- 변환 결과는 `job-transcode-video`가 callback으로 알려준다 (5장). 잡 배포 시 수신 주소를 설정한다 (6장).

## 2. 데이터 모델 (Supabase)

테이블 `videos`

| 컬럼                 | 타입                   | 설명                                                                                                                              |
| -------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `id`                 | uuid, PK               | `objectPath`의 파일명 UUID를 그대로 쓴다                                                                                          |
| `original_path`      | text, unique, **숨김** | 세션 응답의 `objectPath`. 원본의 버킷 안 전체 경로. 예: `uploads/direct/2026/12/16/{uuid}.mov`. complete 호출에 쓴다 (2.1)          |
| `original_url`       | text, unique, **숨김** | 세션 응답의 `url`. 원본의 https 전체 주소. 예: `https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/{uuid}.mov`. callback의 `source`와 비교한다 (2.1) |
| `title`              | text                   | 사용자가 입력한 제목. 비우면 원본 파일명                                                                                          |
| `original_file_name` | text                   |                                                                                                                                   |
| `content_type`       | text                   |                                                                                                                                   |
| `size_bytes`         | bigint                 |                                                                                                                                   |
| `duration_sec`       | numeric, null 허용     | 브라우저에서 읽은 길이. 읽지 못하면 null                                                                                          |
| `status`             | text                   | `uploading` / `processing` / `ready` / `failed`                                                                                   |
| `playlist_url`       | text, null 허용        | 재생 주소(HLS `master.m3u8`). 성공 callback의 `playback` 그대로. 예: `https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/{uuid}_hls/master.m3u8` |
| `thumbnail_url`      | text, null 허용        | 썸네일 주소. 성공 callback의 `thumbnail` 그대로. 예: `https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/{uuid}_thumbnail.jpg` |
| `preview_url`        | text, null 허용        | 미리보기 주소. 성공 callback의 `preview` 그대로. 예: `https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/{uuid}_preview.mp4` |
| `error_message`      | text, null 허용        | callback이 보낸 실패 사유                                                                                                         |
| `created_at`         | timestamptz            | 기본값 `now()`                                                                                                                    |
| `uploaded_at`        | timestamptz            | complete 성공 시각                                                                                                                |
| `finished_at`        | timestamptz            | callback을 받은 시각 (성공·실패 모두)                                                                                             |

- 접근: Next.js 서버에서만 secret 키(`sb_secret_...`)로 읽고 쓴다. RLS는 켜고 정책은 두지 않는다 (브라우저에서 직접 접근 불가).
- 주소는 dev-api와 잡이 준 https 전체 주소를 그대로 저장한다. 이 앱은 호스트를 따로 설정하지 않고 주소를 만들지도 않는다 (3장).

### 2.1 숨김 필드

- `original_path`, `original_url`은 브라우저로 보내지 않는다. 페이지, API 응답, 클라이언트 컴포넌트 props 어디에도 넣지 않는다. Supabase에서 읽을 때 필요한 컬럼만 고르고 (`select *` 금지), 응답은 화면에 필요한 필드만 담은 객체로 만든다.
- 쓰는 곳은 서버뿐이다: `/upload-direct-complete` 호출, callback의 행 찾기와 경로 검사.
- 이유: 원본이 결과물과 같은 공개 버킷에 있어 경로를 알면 원본을 내려받을 수 있다. 다만 결과물 경로에 같은 UUID가 보이므로 확장자만 맞히면 찾을 수 있다. 내부 테스트용이라 이 정도로 둔다.

## 3. 파일 주소 규칙

주소는 모두 받은 https 전체 주소를 그대로 쓴다. 호스트를 붙이거나 떼지 않는다. 실제 파일 이름은 `job-transcode-video` 스펙 6장의 규칙(`{uuid}_hls/master.m3u8`, `{uuid}_thumbnail.jpg`, `{uuid}_preview.mp4`)을 따르지만, 이 앱은 그 규칙으로 주소를 계산하지 않는다.

| 파일                    | 주소             | 받는 곳                           |
| ----------------------- | ---------------- | --------------------------------- |
| 원본 (숨김)             | `original_url`   | `/upload-direct-session` 응답 `url` |
| 재생 (HLS)              | `playlist_url`   | 성공 callback `playback`          |
| 썸네일                  | `thumbnail_url`  | 성공 callback `thumbnail`         |
| 미리보기 (무음 3초 mp4) | `preview_url`    | 성공 callback `preview`           |

- 주소 필드가 null이면 해당 파일은 없다 (썸네일 대신 자리표시자, 미리보기 재생 안 함).
- dev 버킷에서는 세션 응답 `url`(dev-api의 `GCP_IMAGE_HOST` = `https://dev-image.aboutfishing.kr`)과 잡의 `source`(잡 SPEC 7.1의 버킷별 주소)가 같은 호스트로 만들어진다. 그래서 둘을 문자열 그대로 비교할 수 있다.

## 4. 상태 전이

| 상태         | 바뀌는 시점                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `uploading`  | 세션 발급 직후 행 생성                                                                                                               |
| `processing` | `/upload-direct-complete` 성공. 지금이 `uploading`일 때만 바꾼다                                                                     |
| `ready`      | 성공 callback 수신                                                                                                                   |
| `failed`     | 실패 callback 수신, complete가 400으로 실패(형식·크기 위반으로 파일 삭제됨), 또는 `processing`이 된 지 70분이 지나도 callback이 없음 |

- 70분 기준은 잡이 메모리 부족이나 타임아웃으로 종료되거나 callback 전송에 실패한 경우를 위한 것이다. 잡은 시도당 30분, 재시도 1번(`--task-timeout=30m`, `--max-retries=1`)이라 정상 성공 callback도 60분 가까이 걸릴 수 있어, 실행 대기 시간을 더해 70분으로 둔다. 상태 조회 API가 조회할 때 판단한다.
- callback이 complete보다 먼저 오면 (`uploading` 상태) 그대로 `ready`/`failed`로 바꾼다. 변환에 수 분이 걸려 거의 없겠지만 순서를 강제하지 않는다. 뒤늦은 complete는 상태를 되돌리지 않는다 (`processing`으로는 `uploading`에서만 바뀐다).
- 70분 시간 초과로 `failed`가 된 뒤 callback이 오면 callback 값으로 바꾼다 (잡이 늦게 끝난 경우).
- complete 400으로 `failed`(`error_message = "upload rejected"`)가 되면 최종 실패다. 원본이 지워졌으므로 이후 callback은 무시하고 상태를 바꾸지 않는다. 이미 `ready`였어도 `failed`로 바꾸고 결과 주소를 비운다 (upload.md 3장).
- `uploading`에서 멈춘 행(브라우저를 닫음 등)은 정리하지 않는다.

## 5. 변환 결과 callback

잡의 전송 규격은 `aboutfishing-batch-jobs/job-transcode-video/SPEC.md` 7장을 따른다.

### `POST /api/transcode/callback`

잡은 `Content-Type: application/json`으로 보낸다. 테스트 단계에서는 인증 헤더를 보내지 않는다. 원본 주소를 아는 사람은 상태를 바꿀 수 있으므로 운영 전에 인증 방식을 정한다.

성공 요청 예시

```json
{
  "source": "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/66a3250e-7a59-41ce-93ea-f4609948dfaf.mov",
  "playback": "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/66a3250e-7a59-41ce-93ea-f4609948dfaf_hls/master.m3u8",
  "thumbnail": "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/66a3250e-7a59-41ce-93ea-f4609948dfaf_thumbnail.jpg",
  "preview": "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/66a3250e-7a59-41ce-93ea-f4609948dfaf_preview.mp4",
  "status": "success",
  "error": null
}
```

실패 요청 예시

```json
{
  "source": "https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/66a3250e-7a59-41ce-93ea-f4609948dfaf.mov",
  "playback": null,
  "thumbnail": null,
  "preview": null,
  "status": "failed",
  "error": "duration 190.2s exceeds limit 181s"
}
```

### 수신 처리

1. 여섯 필드를 모두 확인한다. `source`는 문자열이어야 한다. `status`가 `success`이면 세 결과 주소는 문자열이고 `error`는 null이어야 한다. `failed`이면 일부 파일이 이미 올라갔어도 세 주소는 모두 null이고 `error`는 실패 사유 문자열이어야 한다. 그 외에는 400을 반환한다.
2. `source`와 같은 `videos.original_url`을 찾는다 (문자열 그대로 비교). 행이 없으면 200 `{ "ok": true, "ignored": true }`를 반환한다. 이 앱 밖에서 올린 영상, 운영 CDN(`image.aboutfishing.kr`)이나 다른 버킷(`storage.googleapis.com/...`)의 주소, 원본 주소를 만들지 못해 실패 요청에 온 `SOURCE_PATH` 원문이나 빈 문자열이 모두 여기서 무시된다.
3. 성공이면 `playback`, `thumbnail`, `preview`가 모두 원본 디렉토리 주소(`source`에서 마지막 `/`까지, 예: `https://dev-image.aboutfishing.kr/uploads/direct/2026/12/16/`)로 시작하는지 검사한다. `{uuid}_hls/master.m3u8`처럼 그 아래 하위 폴더에 있어도 된다. 하나라도 맞지 않으면 400을 반환한다.
4. 행이 `failed`이고 `error_message`가 `"upload rejected"`이면 바꾸지 않고 200 `{ "ok": true, "ignored": true }`를 반환한다 (4장, 최종 실패).
5. 성공이면 상태를 `ready`로 바꾸고 세 주소를 그대로 각각 `playlist_url`, `thumbnail_url`, `preview_url`에 저장한다. 실패이면 상태를 `failed`로 바꾸고 세 주소를 null로 비운다. 두 경우 모두 `error_message`에 `error`를, `finished_at`에 수신 시각을 기록하고 200 `{ "ok": true }`를 반환한다.

같은 영상에 여러 번 요청이 오면 마지막으로 유효한 결과를 반영한다. 70분 시간 초과 후에 도착한 결과도 반영한다. 4번의 최종 실패만 예외다.

- 4번과 5번은 UPDATE 한 번으로 처리한다 (`... where id = :id and error_message is distinct from 'upload rejected'`. `"upload rejected"`는 complete 400만 넣는 값이고, `error_message`가 null이어도 맞게 비교하도록 `is distinct from`을 쓴다). 0건이면 무시 응답을 반환한다.

### 잡의 전송 시점과 재시도

- 성공하면 어느 시도에서든 `master.m3u8`까지 업로드한 뒤 보낸다. 변환 실패는 Cloud Run Job의 마지막 시도(`CLOUD_RUN_TASK_ATTEMPT=1`)에서만 보낸다.
- 요청당 제한 시간은 10초다. 2xx이면 전송을 마친다. 429, 5xx, 네트워크 오류, 타임아웃일 때만 1초, 2초, 4초 간격으로 최대 3번 다시 보낸다. 전송에 실패해도 로그만 남기고 변환 결과는 바꾸지 않는다.
- `RESULT_CALLBACK_URL`이 없거나 공백뿐이면 전송할 JSON을 로그에만 남긴다. 설정한 주소가 유효하지 않으면 변환을 시작하지 않고 callback 없이 실패한다.

## 6. 환경변수

Vercel:

| 이름                        | 값 (dev)                            |
| --------------------------- | ----------------------------------- |
| `AF_API_BASE_URL`           | `https://dev-api.aboutfishing.kr`   |
| `AF_API_KEY`                | dev-api의 `X-AF-API-KEY`            |
| `SUPABASE_URL`              | Supabase 프로젝트 주소              |
| `SUPABASE_SECRET_KEY`       | Supabase secret 키 (`sb_secret_...`) |

- 모두 서버 전용이다. `NEXT_PUBLIC_` 접두어를 붙이지 않는다.
- `SUPABASE_URL`, `SUPABASE_SECRET_KEY`는 Vercel Marketplace의 Supabase 연동을 쓰면 자동으로 들어간다. 이때 함께 들어가는 `NEXT_PUBLIC_SUPABASE_*`, `POSTGRES_*` 등은 쓰지 않는다. 브라우저는 Supabase에 직접 접근하지 않는다.
- 예전 `service_role` 키(`SUPABASE_SERVICE_ROLE_KEY`)는 Supabase가 레거시로 분류했으므로 쓰지 않는다.
- 나머지는 Vercel 프로젝트 설정의 Environment Variables에 직접 넣는다. Production과 Preview에 같은 값을 넣는다 (dev 환경 하나만 쓴다).

`job-transcode-video` (Cloud Run Job):

| 이름                        | 값                                                  |
| --------------------------- | --------------------------------------------------- |
| `RESULT_CALLBACK_URL`       | `https://{Vercel 배포 주소}/api/transcode/callback` |

## 7. 확인 필요

- [ ] 잡 배포 시 `RESULT_CALLBACK_URL`에 이 앱의 수신 주소를 설정하고 성공·실패 요청이 도착하는지 확인한다.

- [ ] dev-api를 Next.js 서버가 대신 호출해도 브라우저 업로드가 되는지 (`upload.md` 6장 "Origin 전달").
- [ ] `dev-image.aboutfishing.kr`이 GCS 버킷 CORS(`cors.json`, origin `*`, GET)를 그대로 내주는지. hls.js가 `.m3u8`, `.ts`를 XHR로 받으므로 CORS가 없으면 재생되지 않는다.
- [ ] 잡은 dev, 운영 버킷이 같이 쓴다 (`job-all-transcode-video`). callback URL이 하나뿐이라 운영 버킷 영상의 callback도 이 앱으로 온다. 운영 CDN 주소는 `original_url`과 같은 행이 없어 무시되므로 테스트 단계에서는 그대로 둔다.
