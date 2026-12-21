# 업로드 페이지

참고: [overview.md](overview.md), `~/Workspace/aboutfishing-api/src/app.controller.ts`의 `upload-direct-session`, `upload-direct-complete` (swagger 설명에 브라우저 예시가 있다)

## 1. 범위

| 구분 | 내용 |
| --- | --- |
| 포함 | 파일 선택, 제목 입력, 조각 업로드와 진행률, 실패 시 이어 올리기, 완료 후 재생 페이지로 이동 |
| 제외 | 여러 파일 동시 업로드, 업로드 취소 후 GCS 파일 정리, 로그인 |

## 2. 화면 (`/upload`)

- 파일 선택: `accept="video/mp4,video/quicktime"`. 변환 잡이 mp4, mov(H.264, H.265)만 받기 때문이다. `accept`는 파일 선택기의 힌트일 뿐이므로 아래에서 확장자를 다시 검사한다.
- 선택 즉시 브라우저에서 검사하고, 걸리면 올리지 않고 안내한다.
  - 확장자: 파일명의 마지막 `.` 뒤가 대소문자 구분 없이 `mp4`, `mov`가 아님. 변환 트리거(`handler-trigger-transcode-video`)가 이 두 확장자만 처리하고, dev-api는 원본 확장자를 그대로 객체 이름에 쓰기 때문이다 (예: `.m4v`는 올라가지만 변환되지 않는다).
  - 크기: 0바이트이거나 1,000,000,000바이트 초과. 변환 잡의 상한(`MAX_SOURCE_BYTES = 1_000_000_000`)이다. dev-api 상한(1,073,741,824바이트)보다 작으므로 이 값을 쓴다.
  - 길이: 181초 초과 (변환 잡과 같은 기준. 3분에 컨테이너 오차 1초를 더한 값). 파일을 object URL로 `<video preload="metadata">`에 넣어 `loadedmetadata`의 `duration`을 읽는다.
  - 길이를 읽는 동안에는 파일 정보 자리에 "영상 확인 중"을 보여주고 업로드 버튼을 누를 수 없게 한다.
  - 길이를 읽지 못하면 (브라우저가 코덱을 모르는 경우 등, 5초 안에 `loadedmetadata`가 오지 않거나 `error`) 막지 않고 올린다. 변환 잡이 다시 검사하고 실패 callback을 보낸다.
  - 길이는 `duration` 값을 그대로 쓴다 (반올림하지 않는다). 서버에도 같은 값을 보내므로 브라우저와 서버의 판단이 같다.
  - `duration`이 유한한 양수가 아니면 (`NaN`, `Infinity`, 0 이하) 길이를 읽지 못한 것으로 보고 막지 않으며, 서버에 `durationSec`를 보내지 않는다 (`duration_sec`는 null).
- 해상도는 브라우저에서 검사하지 않는다 (변환 잡이 검사한다).
- 제목 입력 (선택, 최대 100자). 비우면 파일명이 제목이 된다 (3장).
- 진행률: 올린 바이트 / 전체 바이트 (%) 와 남은 용량.
- 완료되면 `/videos/{id}`로 이동한다.
- `/api/uploads/complete`가 400이면 이동하지 않고 "올린 파일이 형식이나 크기 검사를 통과하지 못했습니다"를 보여준 뒤 다른 파일을 고르게 한다. 409(업로드 미완료)면 2초 뒤 한 번 더 complete를 부르고, 그래도 409면 같은 방식으로 오류를 보여준다. 502면 "잠시 후 다시 시도해 주세요"를 보여준다.

## 3. 서버 API (Next.js Route Handler)

### `POST /api/uploads/session`

- 요청: `{ fileName, contentType, fileSize, durationSec?, title? }`
- 아래 검사에 걸리면 400. 브라우저 검사를 건너뛴 요청을 막는 정도의 확인이다.
  - `fileName`의 확장자가 대소문자 구분 없이 `mp4`, `mov`가 아님
  - `fileSize`가 1 이상 1,000,000,000 이하의 정수가 아님 (변환 잡 상한, 2장)
  - `durationSec`가 있는데 유한한 숫자가 아니거나, 0 이하이거나, 181을 넘음. 없으면 null로 저장한다
- `title`: 앞뒤 공백을 지운다. 사용자가 넣은 제목이 100자를 넘으면 400. 비면 `fileName`을 쓰고, 100자를 넘으면 앞 100자로 자른다 (`original_file_name`에는 전체 파일명을 저장한다). 글자 수는 문자 단위(`Array.from(s).length`)로 센다.
- 동작:
  1. dev-api `POST /upload-direct-session`에 `{ fileName, contentType, fileSize }`를 보낸다. 헤더: `X-AF-API-KEY`, `Content-Type: application/json`, `Origin: {브라우저 요청의 Origin}`.
  2. 응답의 `objectPath`에서 UUID를 꺼내 `videos` 행을 `uploading`으로 만든다. `objectPath`는 `original_path`에, `url`(원본 https 전체 주소)은 `original_url`에 그대로 저장한다.
- 응답: `{ id, uploadUrl }`. `objectPath`와 `url`은 브라우저에 돌려주지 않는다 (overview.md 2.1). `uploadUrl`에 객체 이름이 들어 있을 수 있지만, 올린 본인에게만 가는 값이라 그대로 둔다.
- dev-api가 400이면 400, 그 밖의 오류는 502로 돌려준다.

### `POST /api/uploads/complete`

- 요청: `{ id }`
- 동작: 행의 `original_path`를 본문 `{ "objectPath": original_path }`로 dev-api `POST /upload-direct-complete`에 보낸다. 헤더는 세션 요청과 같다 (`Origin` 제외).
  - 200: 조건부 UPDATE 두 번으로 처리한다. supabase-js로는 `coalesce`/`case`를 한 문장에 쓸 수 없어서다.
    1. `uploaded_at = now() where id = :id and uploaded_at is null`. 처음 성공한 시각을 유지한다 (다시 불러도 시간 초과 기준이 밀리지 않는다).
    2. `status = 'processing' where id = :id and status = 'uploading'`. 0건이면 (callback이 먼저 와서 이미 `ready`/`failed`) 현재 상태를 다시 읽어 응답한다.
    - 두 UPDATE는 서로 다른 컬럼을 조건부로 바꾸므로 한 문장으로 처리한 것과 결과가 같다. 2번이 실패하면 500을 돌려주고, 브라우저가 "완료 확인 다시 시도"로 다시 부르면 복구된다.
  - 400: 최종 실패로 처리한다. 지금 상태와 관계없이 `status = 'failed'`, `error_message = "upload rejected"`, `playlist_url`·`thumbnail_url`·`preview_url`을 null로 바꾼다 (dev-api가 형식·크기 위반으로 원본을 지웠다). 이후 오는 callback은 무시한다 (overview.md 5장). 400으로 돌려준다
  - 그 밖의 오류: 상태를 바꾸지 않고 502로 돌려준다
  - 404: 업로드가 덜 끝남. 상태를 바꾸지 않고 409로 돌려준다
- 응답: `{ id, status }`

## 4. 브라우저 업로드

- `uploadUrl`에 `PUT`으로 8 MB 조각씩 올린다. `Content-Range: bytes {start}-{end}/{total}`. `end`는 조각의 마지막 바이트 위치로, 그 바이트를 포함한다 (`end = start + 조각 크기 - 1`). 마지막 조각 외에는 256 KB의 배수여야 한다.
- `XMLHttpRequest`로 보낸다. 조각 안의 진행률(`upload.onprogress`)을 받을 수 있고, 기존 `aboutfishing-api/test-upload-server/index.html`이 같은 방식으로 동작한다.
- 중간 조각 응답은 308, 마지막은 200 또는 201.
- 308 응답의 `Range: bytes=0-{n}` 헤더로 다음 시작 위치(`n + 1`)를 정한다. `Range` 헤더가 없으면 GCS가 아무것도 받지 않은 것이므로 0부터 다시 올린다.
- 네트워크 오류나 5xx면 `Content-Range: bytes */{total}`로 빈 `PUT`을 보내 받은 범위를 확인한다. 1초, 2초, 4초 간격으로 최대 3번. 빈 `PUT`의 응답별 처리:

| 응답 | 처리 |
| --- | --- |
| 200, 201 | 이미 다 올라갔다 (마지막 조각의 응답만 잃은 경우). complete를 부른다 |
| 308, `Range` 있음 | `n + 1`부터 이어 올린다 |
| 308, `Range` 없음 | 0부터 다시 올린다 |
| 네트워크 오류, 5xx | 다음 간격으로 다시 확인한다. 3번 모두 실패하면 업로드 실패로 안내한다 |
| 그 밖의 4xx | 세션이 만료되는 등 이어 올릴 수 없다. 업로드 실패로 안내한다 |

- 상태 확인으로 받은 위치가 앞으로 가면(응답만 잃고 조각은 저장된 경우) 업로드가 진행 중이므로 확인 횟수를 다시 센다. 위치가 그대로이거나 줄면 계속 센다.
- 마지막 조각이 끝나면 `/api/uploads/complete`를 부른다.

## 5. 완료 조건

- [ ] 브라우저가 길이를 읽을 수 있는 영상이 181초를 넘으면 업로드가 시작되지 않고 안내가 나온다.
- [ ] 확장자가 mp4, mov가 아니거나 1,000,000,000바이트를 넘는 파일을 고르면 업로드가 시작되지 않고 안내가 나온다.
- [ ] 1,000,000,000바이트 이하 mp4, mov를 올리면 `videos`에 행이 생기고 `processing`이 된다.
- [ ] 업로드 중 네트워크를 끊었다 다시 연결하면 처음부터가 아니라 이어서 올라간다.
- [ ] `X-AF-API-KEY`가 브라우저 번들과 네트워크 요청에 나오지 않는다.
- [ ] Vercel 배포 주소에서 실제로 업로드된다.

## 6. 확인 필요

- [ ] **Origin 전달.** dev-api는 요청의 `Origin`으로 세션 URL의 CORS를 정한다. swagger는 "웹 서버가 대신 호출하면 실패한다"고 적었는데, 이는 서버가 Origin을 보내지 않는 경우다. Next.js 서버가 브라우저의 Origin을 그대로 넣어 보내면 될 것으로 보지만 아직 확인하지 않았다. 안 되면 API 키를 브라우저에 노출하는 직접 호출로 바꿀지 정한다.
