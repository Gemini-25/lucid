# 루시드 — 자각몽 훈련 앱 (Android)

연구에서 다뤄진 방법만 근거 수준과 함께 모아, 꿈속에서 "지금 꿈이구나" 하고 알아차리는 **자각몽(루시드 드림)** 을 연습하도록 돕는 안드로이드 앱입니다.
계정도 서버도 없고, 모든 기록은 기기 안에만 저장됩니다.

## 설치

1. [`release/lucid-1.0.0.apk`](release/lucid-1.0.0.apk) 를 휴대폰으로 내려받습니다. (Android 8.0 이상)
2. 파일을 열어 설치합니다. 처음이라면 "출처를 알 수 없는 앱 설치" 를 허용해야 합니다.
3. 앱을 열고 안내에 따라 **알림을 허용** 합니다.

## 기능

| 기능 | 설명 | 근거 |
| --- | --- | --- |
| 꿈 일기 | 깨자마자 기록 · 자각몽 표시 · 선명도/기분 · 꿈 신호/태그 · 검색 · 작성 중 자동 저장 | 제한적 — 꿈을 많이 기억한 날일수록 자각몽도 잦았지만(상관 0.31), 일기만 쓴 연구에서는 늘지 않음 |
| 현실 확인 알림 | 낮 동안 무작위 시각에 알림 → 30초 가이드(질문 → 확인 → 다짐) | 제한적 — 단독으로는 효과가 확인되지 않음. 꿈인지 확인하는 도구이자 보조 습관 |
| MILD | 꿈 떠올리기 → 꿈 신호 → 다짐 반복 → 장면 그리기 가이드 | 강함 — 현실 확인·WBTB 와 함께 일주일 연습했을 때 자각몽을 꾼 밤 9.4% → 17.4% (Aspy 외 2017) |
| WBTB 알람 | 잠자리에 든 뒤 4~6시간에 깨우는 알람(5분 간격 최대 3회) → 깨어 있는 시간 타이머 → MILD/SSILD 로 연결 | 보통 — 단독 효과는 뚜렷하지 않고, MILD·SSILD 와 함께 쓰는 조건 |
| SSILD | 시각·청각·촉각 주기를 소리(틱 1·2·3회)와 진동으로 안내 — 눈을 감고 진행 | 보통 — 대규모 연구 1편에서 MILD 와 비슷한 결과 (4.7% → 16.9%) |
| 소리 신호 (TLR) | 잠들기 전 신호음과 "자각 상태" 를 연결하는 훈련 → 새벽 REM 구간에 같은 신호음을 조용히 재생 | 제한적 — 스마트폰 앱 연구(Konkoly 2024)의 방식을 단순화해 옮긴 것으로, 같은 효과가 나는지는 확인되지 않음 |
| 수면 모드 | 오늘 밤 계획(예상 시간표) · 어두운 시계 화면 · 아침 요약 → 꿈 기록으로 연결 | |
| 통계 | 연속 기록, 자각몽 비율, 주간 그래프, 자주 나오는 꿈 신호, 기법별 자각몽 | |
| 가이드 | 기법별 방법·팁·주의·참고 문헌, 자각몽 유지 요령, 안전 안내, FAQ | |
| 백업 | JSON 파일로 내보내기/가져오기 | |

효과가 검증되지 않은 것(바이노럴 비트, 보조제 등)은 넣지 않았습니다.

## 알람이 잘 울리게 하려면

- WBTB 알람과 소리 신호는 **알람 음량** 으로 울립니다. 잠들기 전에 알람 음량을 확인하세요. (무음 모드에서도 울립니다)
- 방해 금지 모드를 쓴다면 **알람 허용** 을 켜 두세요.
- 제조사 배터리 절전(삼성 "절전 예외 앱", 샤오미 "자동 시작" 등)이 앱을 재우면 알람이 늦을 수 있습니다. 설정에서 **루시드를 배터리 최적화 예외** 로 두면 가장 확실합니다.
- 설정 → **알람 테스트** 에서 5초 뒤 실제 알람을 울려 볼 수 있습니다.
- 휴대폰을 재부팅하면 예약된 알림은 자동으로 복구됩니다.

## 안전

WBTB 는 수면 시간을 줄일 수 있으니 매일 하지 말고 다음 날 여유가 있는 날에 하세요.
수면 장애, 정신 건강 문제(특히 현실감 혼란·정신증 경험)가 있다면 시작 전에 전문가와 상의하세요. 이 앱은 의료 기기가 아닙니다.

## 개발

Capacitor 9 (Android WebView) + React 19 + TypeScript + Vite.

```bash
# Node 24 이상, JDK 21, Android SDK (platform 37, build-tools 37.0.0)
npm install
npm run dev            # 브라우저에서 개발 (알림은 가짜 백엔드로 동작)
npm test               # 단위/컴포넌트 테스트 (Vitest)
npm run build && npm run test:e2e   # 실제 Chromium 에서 E2E (Playwright)
npm run sounds         # 알림음/신호음 다시 합성 (scripts/gen-sounds.mjs)

# APK 빌드
npm run sync           # 웹 빌드 + android 프로젝트로 복사
cd android && ./gradlew assembleRelease   # → app/build/outputs/apk/release/app-release.apk
```

### 구조

```
src/
  lib/         상태 저장소(store), 알림 예약(notifications·sync·schedule), 통계, 백업, 소리
  components/  공용 UI (ui.tsx, icons.tsx)
  content/     기법 가이드 본문과 참고 문헌 (techniques.ts)
  features/    home · onboarding · journal · practice · sleep · more
  styles/      밤하늘 다크 디자인 시스템 (app.css)
android/       Capacitor 안드로이드 프로젝트
  app/src/main/java/com/lucid/dreamapp/
    NotificationChannels.java   알람 스트림(USAGE_ALARM) 알림 채널
    LucidNativePlugin.java      화면 켜짐 유지
tests/e2e/     Playwright 시나리오
scripts/       gen-sounds.mjs (모든 소리를 코드로 합성 — 외부 음원 없음)
```

### 알림 설계 메모

- 화면에서는 `actions.*` 로 상태만 바꾸고, `src/lib/sync.ts` 가 상태 변화를 보고 알림을 다시 예약합니다.
- WBTB/소리 신호는 정확 알람(`setExactAndAllowWhileIdle`) + 알람 스트림 채널, 현실 확인/아침 알림은 일반 알림입니다.
- 소리 신호 한 번은 약 50초짜리 음원(상승하는 3음 × 3회)으로, 잠을 깨우지 않도록 아주 작게 합성되어 있습니다.
- 현실 확인 알림 시각은 날짜별 시드로 정해져서, 다시 예약해도 같은 날의 시각이 바뀌지 않습니다.

### 서명 키

`android/app/lucid-debug.keystore` 는 사이드로드용 공개 키(비밀번호 `android`)입니다.
스토어에 배포하려면 반드시 자신의 키로 교체하세요. 같은 키로 서명한 APK 끼리만 덮어쓰기 업데이트가 됩니다.
