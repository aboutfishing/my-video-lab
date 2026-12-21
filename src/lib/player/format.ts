// 목록·재생 화면의 순수 표시 로직. 서버·브라우저·테스트 어디서나 쓴다.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KST_OFFSET = 9 * HOUR; // Asia/Seoul은 서머타임이 없다

// 초 → `m:ss`. 60분이 넘어도 분을 그대로 쓴다 (예: 75:03). null·음수·NaN이면 null (배지를 그리지 않는다).
export function formatDuration(sec: number | null): string | null {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return null;
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// 한국 시간 기준 달력 날짜
function kstDate(ms: number) {
  const d = new Date(ms + KST_OFFSET);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    // 달력 날짜끼리 뺄 때 쓰는 일 단위 번호
    dayNumber: Math.floor((ms + KST_OFFSET) / DAY),
  };
}

// 올린 시각의 상대 표시 (player.md 2.3). 한국 시간 기준.
//  - 1분 미만(시계가 어긋나 미래인 경우 포함): "방금"
//  - 1시간 미만: "N분 전", 24시간 미만: "N시간 전"
//  - 24시간 이상: 한국 달력으로 하루 전이면 "어제", 2~7일 전이면 "N일 전"
//  - 경과가 7일을 넘으면 `2026.12.16`
export function formatRelativeTime(createdAt: string, now: Date): string {
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return "";
  const diff = now.getTime() - created;

  if (diff < MINUTE) return "방금";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}분 전`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}시간 전`;

  const c = kstDate(created);
  if (diff > 7 * DAY) {
    return `${c.year}.${String(c.month).padStart(2, "0")}.${String(c.day).padStart(2, "0")}`;
  }
  const dayDiff = kstDate(now.getTime()).dayNumber - c.dayNumber;
  return dayDiff <= 1 ? "어제" : `${dayDiff}일 전`;
}

// UUID 형식인지 (DB 조회 전에 잘못된 id를 거른다)
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}
