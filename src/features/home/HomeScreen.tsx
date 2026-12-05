import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  IconBell,
  IconBook,
  IconCheck,
  IconChevron,
  IconEye,
  IconMoon,
  IconPlus,
  IconSparkle,
  IconTarget,
} from '../../components/icons'
import { Badge, Button, Card, EmptyState, Screen, SectionTitle, Stat, toast, useNow } from '../../components/ui'
import { activityDayKey, activityDayRange, formatDate, formatRelativeDate, formatTime, fromDateKey, toDateKey } from '../../lib/dates'
import { getNotificationPermission, requestNotificationPermission } from '../../lib/notifications'
import { programPhase } from '../../lib/program'
import { computeStats, realityChecksOn } from '../../lib/stats'
import { useStore } from '../../lib/store'
import { resyncAll } from '../../lib/sync'
import { ProgramCard } from '../program/ProgramCard'
import { newDreamNavOptions } from '../program/shared'
import { SignFinderCard } from '../signs/SignFinderCard'
import { dreamHeadline, greetingFor, hasBedtimePractice, pickDailyTip, planSummary, recentDreams } from './helpers'
import './home.css'

type NotifPermission = Awaited<ReturnType<typeof getNotificationPermission>>

/** 알림을 지금 상태에 맞게 다시 예약합니다. 실패해도 화면에는 영향을 주지 않습니다. */
function resyncQuietly(): void {
  try {
    void Promise.resolve(resyncAll()).catch(() => {})
  } catch {
    // 무시
  }
}

function RoutineRow({
  icon,
  title,
  detail,
  done,
  onClick,
  testId,
}: {
  icon: ReactNode
  title: string
  detail: string
  done: boolean
  onClick: () => void
  testId: string
}) {
  return (
    <button type="button" className="list-item" onClick={onClick} data-testid={testId} data-done={done ? 'true' : 'false'}>
      <span className={done ? 'list-icon home-done' : 'list-icon'}>{done ? <IconCheck /> : icon}</span>
      <span className="grow home-row-text">
        <span className="h3">{title}</span>
        <span className="small muted">{detail}</span>
      </span>
      {done ? <Badge variant="success">완료</Badge> : null}
      <IconChevron className="chevron" />
    </button>
  )
}

export function HomeScreen() {
  const data = useStore()
  const { settings, dreams, practice, activeSession } = data
  const navigate = useNavigate()

  // 1분마다(그리고 앱으로 돌아올 때) 갱신해서 인사말과 '오늘'이 자정·새벽 4시를 넘겨도 맞게 유지합니다.
  const now = useNow(60_000)
  // 달력 날짜: 날짜 표시, 연속 기록 같은 통계, 오늘의 팁
  const today = toDateKey(now)
  // 앱의 '오늘' (새벽 4시에 바뀌는 하루): 오늘 현실 확인 횟수, 아침 꿈 카드, 오늘의 루틴. 2주 프로그램과 같은 하루예요.
  const activityDay = activityDayKey(now)

  const stats = useMemo(() => computeStats(data, fromDateKey(today)), [data, today])
  const rcToday = useMemo(() => realityChecksOn(practice, activityDay), [practice, activityDay])
  const latestDreams = useMemo(() => recentDreams(dreams, 3), [dreams])
  // 자정 ~ 새벽 4시에는 달력의 오늘 날짜로 적은 꿈(수면 모드의 '꿈 메모하기' 등)도 '오늘' 의 꿈으로 봅니다.
  // 바로 아래 '최근 꿈' 에 '오늘' 로 보이는 꿈을 두고 기억나냐고 다시 묻지 않게요. (그 밖의 시간에는 둘이 같은 날이에요)
  const hasDreamToday = useMemo(
    () => dreams.some((d) => d.date === activityDay || d.date === today),
    [dreams, activityDay, today],
  )
  const practicedToday = useMemo(() => {
    const { start, end } = activityDayRange(activityDay)
    return hasBedtimePractice(practice, start, end)
  }, [practice, activityDay])
  const tip = useMemo(() => pickDailyTip(fromDateKey(today)), [today])

  const rcTarget = settings.rcPerDay
  // 2주 프로그램을 하는 동안에는 '오늘의 루틴' 대신 프로그램의 오늘 할 일을 보여 줍니다. (같은 내용이 두 번 나오지 않게)
  const programActive = settings.program !== null && programPhase(settings.program, activityDay) === 'active'
  const rcDone = rcToday >= rcTarget
  // 오늘의 꿈을 적으러 갈 때: 자정 ~ 새벽 4시에는 '오늘'(전날) 날짜로 기록을 열어, 저장하면 바로 위 카드와 루틴에 체크돼요.
  // 그 '오늘' 의 꿈을 이미 적었다면('하나 더 기록') 날짜를 넘기지 않습니다. 지금 꾼 꿈은 깨어난 날(달력의 오늘)의 것이라,
  // 전날로 적으면 연속 기록이 끊기고 새벽 4시가 지나 다시 기억나냐고 묻게 돼요.
  const writeDream = (): void => {
    void navigate('/journal/new', hasDreamToday ? undefined : newDreamNavOptions(Date.now()))
  }

  /* ---------------------------- 알림 권한 배너 ---------------------------- */

  const wantsNotifications = settings.rcEnabled || settings.morningEnabled || activeSession !== null
  const [permission, setPermission] = useState<NotifPermission | null>(null)
  const [requesting, setRequesting] = useState(false)
  const lastPermission = useRef<NotifPermission | null>(null)
  const requestInFlight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (!wantsNotifications) return
    let cancelled = false
    const check = (): void => {
      getNotificationPermission()
        .then((p) => {
          if (cancelled) return
          // 휴대폰 설정에서 알림을 켜고 돌아온 경우: 밀린 알림을 다시 예약합니다.
          const prev = lastPermission.current
          if (prev !== null && prev !== 'granted' && p === 'granted') resyncQuietly()
          lastPermission.current = p
          setPermission(p)
        })
        .catch(() => {
          // 확인하지 못하면 배너를 띄우지 않습니다.
        })
    }
    check()
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [wantsNotifications])

  const showBanner = wantsNotifications && permission !== null && permission !== 'granted'

  const onAllowNotifications = async (): Promise<void> => {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setRequesting(true)
    try {
      const result = await requestNotificationPermission()
      // 권한 창이 닫히며 위의 확인이 먼저 끝났다면 이미 다시 예약했으므로 한 번만 합니다.
      const alreadyGranted = lastPermission.current === 'granted'
      lastPermission.current = result
      if (result === 'granted') {
        if (!alreadyGranted) resyncQuietly()
        toast('알림을 켰어요. 이제 제때 알려 드릴게요.')
      } else {
        toast('휴대폰 설정에서 루시드의 알림을 허용해 주세요.')
      }
      if (mounted.current) setPermission(result)
    } catch {
      toast('알림 설정을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      requestInFlight.current = false
      if (mounted.current) setRequesting(false)
    }
  }

  /* ------------------------------- 화면 ------------------------------- */

  const upcomingWbtb =
    activeSession && activeSession.wbtbAt !== null && activeSession.wbtbWokeAt === null && activeSession.wbtbAt > now
      ? activeSession.wbtbAt
      : null

  return (
    <Screen testId="home-screen">
      <header className="home-greeting">
        <div className="small muted" data-testid="home-date">
          {formatDate(now)}
        </div>
        <h1 className="display" data-testid="home-greeting">
          {greetingFor(new Date(now).getHours())}
        </h1>
      </header>

      {showBanner ? (
        <Card variant="gold" testId="home-notification-banner">
          <div className="row">
            <span className="home-card-icon" aria-hidden="true">
              <IconBell />
            </span>
            <div className="grow">
              <div className="h3">알림이 꺼져 있어요</div>
              <div className="small muted">알림을 허용해야 현실 확인 알림과 수면 모드의 알람, 소리 신호를 받을 수 있어요.</div>
            </div>
          </div>
          <Button
            variant="gold"
            block
            disabled={requesting}
            onClick={() => void onAllowNotifications()}
            data-testid="home-allow-notifications"
          >
            알림 허용
          </Button>
        </Card>
      ) : null}

      <Card variant="highlight" testId="home-tonight">
        {activeSession ? (
          <>
            <div className="row">
              <span className="home-card-icon pulse" aria-hidden="true">
                <IconMoon />
              </span>
              <div className="grow">
                <div className="h2">수면 모드 진행 중</div>
                <div className="small muted">{formatTime(activeSession.startedAt)}에 시작했어요</div>
                {upcomingWbtb !== null ? (
                  <div className="small muted">WBTB 알람은 {formatTime(upcomingWbtb)}에 울려요</div>
                ) : null}
              </div>
            </div>
            <Button block onClick={() => navigate('/sleep/active')} data-testid="home-open-sleep">
              수면 모드 열기
            </Button>
          </>
        ) : (
          <>
            <div className="row">
              <span className="home-card-icon" aria-hidden="true">
                <IconMoon />
              </span>
              <div className="grow">
                <div className="small muted">오늘 밤 계획</div>
                <div className="h2" data-testid="home-plan-summary">
                  {planSummary(settings.plan)}
                </div>
              </div>
            </div>
            <Button block onClick={() => navigate('/sleep')} data-testid="home-start-sleep">
              오늘 밤 시작하기
            </Button>
          </>
        )}
      </Card>

      {hasDreamToday ? (
        <Card tight testId="home-morning-done">
          <div className="row-between">
            <div className="row grow">
              <span className="home-ok-icon" aria-hidden="true">
                <IconCheck />
              </span>
              <span className="small">오늘의 꿈을 기록했어요</span>
            </div>
            <Button variant="secondary" onClick={writeDream} data-testid="home-add-dream">
              하나 더 기록
            </Button>
          </div>
        </Card>
      ) : (
        <Card variant="gold" testId="home-morning-prompt">
          <div>
            <div className="h2">어젯밤 꿈, 기억나세요?</div>
            <div className="small muted">꿈의 기억은 금방 흐려져요. 떠오르는 장면부터 바로 적어 두세요.</div>
          </div>
          <Button
            variant="gold"
            block
            icon={<IconPlus />}
            onClick={writeDream}
            data-testid="home-add-dream"
          >
            꿈 기록하기
          </Button>
        </Card>
      )}

      <ProgramCard />

      <div className="grid-3">
        <div className="home-stat" data-testid="home-streak">
          <Stat value={`${stats.journalStreak}일`} label="연속 기록" />
        </div>
        <div className="home-stat" data-testid="home-lucid-count">
          <Stat value={`${stats.lucidDreams}회`} label="자각몽" gold />
        </div>
        <div className="home-stat" data-testid="home-rc-today">
          <Stat value={`${rcToday}/${rcTarget}`} label="오늘 현실 확인" />
        </div>
      </div>

      <Button
        variant="secondary"
        size="lg"
        block
        icon={<IconEye />}
        onClick={() => navigate('/practice/reality-check')}
        data-testid="home-reality-check"
      >
        지금 현실 확인하기
      </Button>

      {programActive ? null : (
        <section className="stack-sm">
          <SectionTitle>오늘의 루틴</SectionTitle>
          <div className="list home-routine" data-testid="home-routine">
            <RoutineRow
              icon={<IconBook />}
              title="꿈 일기 쓰기"
              detail={hasDreamToday ? '오늘 아침의 꿈을 기록했어요' : '잊기 전에 바로 적어 보세요'}
              done={hasDreamToday}
              onClick={writeDream}
              testId="home-routine-journal"
            />
            <RoutineRow
              icon={<IconEye />}
              title="현실 확인"
              detail={rcDone ? `${rcToday}/${rcTarget}회 · 오늘 목표를 채웠어요` : `${rcToday}/${rcTarget}회`}
              done={rcDone}
              onClick={() => navigate('/practice/reality-check')}
              testId="home-routine-rc"
            />
            <RoutineRow
              icon={<IconTarget />}
              title="잠들기 전 훈련"
              detail={practicedToday ? '오늘 훈련을 마쳤어요' : 'MILD, SSILD, 소리 신호 훈련 중 하나를 해 보세요'}
              done={practicedToday}
              onClick={() => navigate('/practice')}
              testId="home-routine-practice"
            />
          </div>
        </section>
      )}

      {tip ? (
        <section className="stack-sm">
          <SectionTitle>오늘의 팁</SectionTitle>
          <Card testId="home-tip">
            <div className="home-tip">
              <span className="home-tip-icon" aria-hidden="true">
                <IconSparkle />
              </span>
              <p className="grow" data-testid="home-tip-text">
                {tip.text}
              </p>
            </div>
            <div>
              <Badge variant="neutral">{tip.source}</Badge>
            </div>
          </Card>
        </section>
      ) : null}

      <SignFinderCard />

      <section className="stack-sm">
        <SectionTitle>최근 꿈</SectionTitle>
        {latestDreams.length > 0 ? (
          <div className="list" data-testid="home-recent-dreams">
            {latestDreams.map((dream) => (
              <button
                key={dream.id}
                type="button"
                className="list-item"
                onClick={() => navigate(`/journal/${encodeURIComponent(dream.id)}`)}
                data-testid="home-recent-dream"
              >
                <span className="grow home-row-text">
                  <span className="h3 home-ellipsis">{dreamHeadline(dream)}</span>
                  {/* 위의 아침 꿈 카드와 같은 '오늘'(새벽 4시에 바뀌는 하루)로 적어요. 자정을 넘겨 적은 꿈은 달력의 오늘과 견줘요 */}
                  <span className="small muted">
                    {formatRelativeDate(dream.date, dream.date > activityDay ? today : activityDay)}
                  </span>
                </span>
                {dream.lucid ? <Badge variant="gold">자각몽</Badge> : null}
                <IconChevron className="chevron" />
              </button>
            ))}
          </div>
        ) : (
          <div data-testid="home-recent-empty">
            <EmptyState
              emoji="🌙"
              title="아직 기록한 꿈이 없어요"
              description="내일 아침, 눈을 뜨자마자 첫 꿈을 적어 보세요."
            />
          </div>
        )}
      </section>
    </Screen>
  )
}
