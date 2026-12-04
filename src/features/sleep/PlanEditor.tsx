import { IconAlarm, IconSound } from '../../components/icons'
import { Button, Card, Segmented, Stepper, ToggleRow } from '../../components/ui'
import { formatDuration, formatTime } from '../../lib/dates'
import { MINUTE, buildSleepSchedule } from '../../lib/schedule'
import { actions } from '../../lib/store'
import { CUE_VOLUME_LABEL, LIMITS, type CueVolume, type SleepPlan } from '../../lib/types'
import { SLEEP_EVENT_LABEL, buildEvents, formatEvent, type SleepEvent } from './shared'

const CUE_VOLUMES: readonly CueVolume[] = ['soft', 'medium', 'loud']
const VOLUME_OPTIONS = CUE_VOLUMES.map((v) => ({ value: v, label: CUE_VOLUME_LABEL[v] }))

const CHECKLIST: readonly string[] = [
  '알람 음량을 확인하세요 (WBTB 알람과 신호는 알람 음량으로 울려요)',
  '방해 금지 모드에서도 알람은 허용해 두세요',
  '휴대폰은 충전기에 연결하고 머리맡에 두세요',
  '배터리 절전이 앱을 재우지 않도록 설정에서 루시드를 예외로 두면 더 확실해요',
  '스마트워치를 차고 잔다면, 워치 앱의 ‘워치 착용 중 휴대전화 알림 음소거’를 끄고 워치를 찬 채로 알람 테스트를 해 보세요',
  '오늘 밤에는 휴대폰의 ‘자동 다시 시작’과 밤사이 업데이트 설치를 꺼 두세요 (다시 시작된 뒤에는 잠금을 풀기 전까지 알람이 울리지 않아요)',
  'WBTB 는 수면을 줄일 수 있으니 매일 하지 말고 여유 있는 날에 하세요',
]

/** 알람 목록 (시간순). now 를 주면 이미 지난 알람은 흐리게 표시합니다. */
export function EventList({ events, now }: { events: readonly SleepEvent[]; now?: number }) {
  return (
    <ul className="sleep-timeline">
      {events.map((e, i) => {
        const past = now !== undefined && e.at <= now
        return (
          <li key={`${e.kind}-${e.at}-${i}`} className={past ? 'sleep-timeline-past' : undefined}>
            {e.kind === 'wbtb' ? <IconAlarm /> : <IconSound />}
            <span>{formatEvent(e)}</span>
            {past ? <span className="tiny">지났어요</span> : null}
          </li>
        )
      })}
    </ul>
  )
}

/** WBTB 알람이 몇 번, 몇 분 간격으로 울리는지 안내 문구 */
function wbtbRingHint(rings: readonly number[]): string {
  if (rings.length < 2) return '깼다고 알려 주면 알람은 바로 꺼져요.'
  const gap = Math.max(1, Math.round((rings[1] - rings[0]) / MINUTE))
  return `알람은 ${gap}분 간격으로 최대 ${rings.length}번 울려요. 깼다고 알려 주면 남은 알람은 꺼져요.`
}

/** 오늘 밤 계획 편집기. 바꾸는 즉시 저장됩니다. */
export function PlanEditor({
  plan,
  now,
  onPreviewCue,
}: {
  plan: SleepPlan
  now: number
  onPreviewCue: () => void
}) {
  const schedule = buildSleepSchedule(now, plan)
  const events = buildEvents(schedule.wbtbAt, schedule.cueTimes)

  return (
    <>
      <Card testId="sleep-wbtb-card" className="sleep-plan-card">
        <ToggleRow
          title="WBTB 알람"
          description="자다가 한 번 깨서 MILD 를 하고 다시 자요. 가장 근거가 탄탄한 조합이에요."
          checked={plan.wbtbEnabled}
          onChange={(next) => actions.updatePlan({ wbtbEnabled: next })}
          testId="sleep-wbtb-toggle"
        />
        {plan.wbtbEnabled ? (
          <>
            <hr className="divider" />
            <div className="row-between">
              <span className="sleep-plan-label">잠자리에 든 뒤</span>
              <Stepper
                value={plan.wbtbAfterMinutes}
                onChange={(next) => actions.updatePlan({ wbtbAfterMinutes: next })}
                min={LIMITS.wbtbAfterMinutes.min}
                max={LIMITS.wbtbAfterMinutes.max}
                step={LIMITS.wbtbAfterMinutes.step}
                format={formatDuration}
                label="잠자리에 든 뒤 WBTB 알람까지"
                testId="sleep-wbtb-after"
              />
            </div>
            <div className="row-between">
              <span className="sleep-plan-label">깨어 있을 시간</span>
              <Stepper
                value={plan.wbtbAwakeMinutes}
                onChange={(next) => actions.updatePlan({ wbtbAwakeMinutes: next })}
                min={LIMITS.wbtbAwakeMinutes.min}
                max={LIMITS.wbtbAwakeMinutes.max}
                step={LIMITS.wbtbAwakeMinutes.step}
                format={formatDuration}
                label="깨어 있을 시간"
                testId="sleep-wbtb-awake"
              />
            </div>
            <p className="tiny faint">{wbtbRingHint(schedule.wbtbRings)}</p>
          </>
        ) : null}
      </Card>

      <Card testId="sleep-cue-card" className="sleep-plan-card">
        <ToggleRow
          title="REM 소리 신호"
          description="잠들기 전에 훈련한 신호음을 새벽 꿈 구간에 조용히 들려줘요."
          checked={plan.cueEnabled}
          onChange={(next) => actions.updatePlan({ cueEnabled: next })}
          testId="sleep-cue-toggle"
        />
        {plan.cueEnabled ? (
          <>
            <hr className="divider" />
            <div className="row-between">
              <span className="sleep-plan-label">잠자리에 든 뒤</span>
              <Stepper
                value={plan.cueStartAfterMinutes}
                onChange={(next) => actions.updatePlan({ cueStartAfterMinutes: next })}
                min={LIMITS.cueStartAfterMinutes.min}
                max={LIMITS.cueStartAfterMinutes.max}
                step={LIMITS.cueStartAfterMinutes.step}
                format={formatDuration}
                label="잠자리에 든 뒤 첫 신호까지"
                testId="sleep-cue-start"
              />
            </div>
            <div className="row-between">
              <span className="sleep-plan-label">간격</span>
              <Stepper
                value={plan.cueIntervalMinutes}
                onChange={(next) => actions.updatePlan({ cueIntervalMinutes: next })}
                min={LIMITS.cueIntervalMinutes.min}
                max={LIMITS.cueIntervalMinutes.max}
                step={LIMITS.cueIntervalMinutes.step}
                format={formatDuration}
                label="신호 간격"
                testId="sleep-cue-interval"
              />
            </div>
            <div className="row-between">
              <span className="sleep-plan-label">횟수</span>
              <Stepper
                value={plan.cueCount}
                onChange={(next) => actions.updatePlan({ cueCount: next })}
                min={LIMITS.cueCount.min}
                max={LIMITS.cueCount.max}
                format={(n) => `${n}회`}
                label="신호 횟수"
                testId="sleep-cue-count"
              />
            </div>
            <div className="stack-sm">
              <span className="sleep-plan-label">신호 크기</span>
              <Segmented
                value={plan.cueVolume}
                onChange={(next) => actions.updatePlan({ cueVolume: next })}
                options={VOLUME_OPTIONS}
                label="신호 크기"
              />
            </div>
            <Button variant="secondary" icon={<IconSound />} onClick={onPreviewCue} data-testid="sleep-cue-preview">
              신호 들어보기
            </Button>
            <p className="tiny faint">
              밤에 실제로 들리는 크기는 휴대폰의 알람 음량을 따라가요. 잠을 깨우지 않을 만큼 작게 맞춰 두세요.
            </p>
          </>
        ) : null}
      </Card>

      <Card testId="sleep-timeline">
        <div className="h3">오늘 밤 예상 시간표</div>
        {events.length > 0 ? (
          <>
            <p className="small muted">지금({formatTime(now)}) 잠들면 이렇게 울려요.</p>
            <EventList events={events} />
            {plan.wbtbEnabled && plan.cueEnabled ? (
              <p className="tiny faint">
                {SLEEP_EVENT_LABEL.wbtb} 앞뒤로 깨어 있는 동안에는 {SLEEP_EVENT_LABEL.cue}를 건너뛰어요.
              </p>
            ) : null}
          </>
        ) : (
          <p className="muted">예약할 알람이 없어요. 꿈 일기만 기록해요.</p>
        )}
      </Card>

      <Card testId="sleep-checklist">
        <div className="h3">잠들기 전 확인</div>
        <ul className="bullets small">
          {CHECKLIST.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </Card>
    </>
  )
}
