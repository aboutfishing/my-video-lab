# my-video-lab

동영상을 웹에서 올리고, 변환이 끝나면 목록에서 골라 재생해 보는 **내부 테스트용** 서비스입니다.
기존에 만든 대용량 직접 업로드(`aboutfishing-api`)와 동영상 변환(`aboutfishing-batch-jobs`)을 실제 화면에서 확인하는 것이 목적입니다.

> 업로드, 목록, 재생 화면과 변환 callback API까지 구현해 Vercel에 배포했습니다. 실제 업로드부터 재생까지의 확인이 남았습니다.

배포 주소: https://my-video-lab.vercel.app

## 기능

- **업로드** (`/upload`): mp4, mov를 1,000,000,000바이트, 181초까지 올립니다. 8 MB씩 나눠 GCS에 직접 올리고, 연결이 끊기면 이어서 올립니다.
- **목록** (`/`): 최근 50개를 세로 카드로 보여줍니다. 변환 중인 영상은 10초마다 상태를 다시 확인합니다.
- **재생** (`/videos/[id]`): 변환이 끝난 영상을 HLS로 재생합니다. 화질은 네트워크 상황에 따라 자동으로 바뀝니다.

로그인 없이 누구나 접근하고, dev 환경(dev-api, dev 버킷)만 씁니다.

## 구성

| 구분 | 사용 |
| --- | --- |
| 웹 | Next.js (App Router), Vercel 배포 |
| DB | Supabase. 영상 목록과 변환 상태만 저장 |
| 업로드 | `aboutfishing-api`의 `/upload-direct-session`, `/upload-direct-complete` (dev-api.aboutfishing.kr) |
| 파일 저장 | GCS `dev-images-v2-aboutfishing-kr`, 공개 주소 `https://dev-image.aboutfishing.kr` |
| 변환 | `aboutfishing-batch-jobs`의 `handler-trigger-transcode-video`, `job-transcode-video` |
| 재생 | hls.js (Safari 등은 브라우저 기본 재생) |

```
브라우저 → Next.js API → dev-api        업로드 세션 발급, 완료 확인
브라우저 → GCS                          파일 업로드 (Next.js를 거치지 않음)
GCS 업로드 이벤트 → 변환 잡             HLS, 썸네일, 미리보기 생성
변환 잡 → Next.js API (callback)        성공·실패를 Supabase에 기록
브라우저 → Next.js API → Supabase       10초 폴링으로 상태 조회
```

## 스펙

| 문서 | 내용 |
| --- | --- |
| [docs/specs/overview.md](docs/specs/overview.md) | 전체 흐름, 데이터 모델, 파일 주소 규칙, 변환 callback 규격, 환경변수 |
| [docs/specs/upload.md](docs/specs/upload.md) | 업로드 페이지와 업로드 API |
| [docs/specs/player.md](docs/specs/player.md) | 목록, 재생 페이지와 상태 조회 API |

## 환경변수

Vercel 프로젝트에 넣습니다. 모두 서버 전용입니다. 값과 설명은 [overview.md](docs/specs/overview.md) 6장을 보세요.

- `AF_API_BASE_URL`, `AF_API_KEY`
- `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (Vercel Marketplace의 Supabase 연동 시 자동)

## 개발

```sh
pnpm install
pnpm dev
pnpm test               # 단위 테스트
pnpm test:integration   # 통합 테스트 (실제 dev Supabase 사용)
pnpm test:e2e           # Playwright E2E (dev 서버와 dev Supabase의 테스트 행 a6b63599-… 필요. 테스트 행이 목록 최신 50개 안에 있어야 함)
```

통합 테스트는 dev Supabase에 테스트 행을 만들고 지우므로 `.env.local`(`SUPABASE_URL`, `SUPABASE_SECRET_KEY`)이 필요합니다. 두 값이 없으면 건너뜁니다. dev-api는 가짜로 대체해 실제로 호출하지 않습니다.

환경변수는 `.env.example`을 참고해 `.env.local`에 넣습니다.

## 배포

Vercel 프로젝트 `my-video-lab`(production 주소 https://my-video-lab.vercel.app)에 Vercel CLI로 배포합니다. GitHub 연동은 쓰지 않으므로 `main`에 푸시해도 자동으로 배포되지 않습니다.

> Vercel 무료(Hobby) 요금제에서 GitHub 연동으로 배포하려면 저장소가 **public repository**여야 합니다. Hobby는 GitHub 조직(`aboutfishing`)의 비공개 저장소를 연결할 수 없고, 연결하려 하면 Pro 결제를 요구합니다.
>
> **현재 이 저장소는 Vercel 무료 배포를 위해 임시로 public으로 설정해 두었습니다.** 테스트가 끝나면 private으로 되돌립니다. 저장소에 키, 토큰, `.env.local` 같은 비밀 값을 커밋하지 마세요.

```sh
npx vercel login                          # 처음 한 번
npx vercel link --yes --project my-video-lab   # 처음 한 번. .vercel/ 생성 (git 제외)
npx vercel deploy --prod                  # production 배포
```

- 배포는 커밋된 상태의 `main`에서 합니다. Hobby 요금제는 최신 커밋 작성자가 Vercel 계정 주인(로그인에 연결된 GitHub 계정)이어야 배포를 허용합니다.
- 환경변수 4개(위 "환경변수")는 Production과 Preview에 같은 값으로 넣어 두었습니다. 바꿀 때는 지우고 다시 넣은 뒤 다시 배포해야 반영됩니다.

  ```sh
  npx vercel env rm SUPABASE_URL production --confirm-name SUPABASE_URL
  printf '%s' '<값>' | npx vercel env add SUPABASE_URL production
  ```

  값은 표준입력으로 넘깁니다. CLI 69.6의 `--value`는 `-`를 표준입력으로 읽지 않아, `--value -`로 넣었을 때 앱이 값을 읽지 못했습니다. 값은 쓰기 전용이라 `vercel env pull`로 확인할 수 없습니다.
- `vercel link`는 `.env.local`에 `VERCEL_OIDC_TOKEN`을 추가합니다. 이 앱은 쓰지 않습니다.
- 배포 후 `/`, `/videos/a6b63599-bd2a-4a52-97aa-962e21fdbdc4`가 200이면 Supabase 연결이 정상입니다. 오류는 `npx vercel logs -e production -s 10m`으로 봅니다.

## 남은 일

- 변환 결과가 이 앱에 도착하는지 확인. Cloud Run Job `job-all-transcode-video`의 `RESULT_CALLBACK_URL`은 `https://my-video-lab.vercel.app/api/transcode/callback`으로 설정했습니다 ([overview.md](docs/specs/overview.md) 5~6장).
- Next.js 서버가 dev-api를 대신 호출해도 브라우저 업로드가 되는지 확인 ([upload.md](docs/specs/upload.md) 6장)
- `dev-image.aboutfishing.kr`이 HLS 재생에 필요한 CORS 헤더를 내주는지 확인
