import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { IconBack, IconChevron } from '../../components/icons'
import { Button, IconButton, Screen, useNow } from '../../components/ui'
import {
  WEEKDAY_LONG,
  WEEKDAY_SHORT,
  addMonths,
  clampMonth,
  dayLabel,
  dayStats,
  formatMonth,
  isDayEnabled,
  monthBounds,
  monthKeyOf,
  monthMatrix,
  monthSummary,
} from '../../lib/calendar'
import { formatDate, isDateKey, toDateKey, todayKey } from '../../lib/dates'
import { useStore } from '../../lib/store'
import { recallView, rememberView } from '../../lib/viewMemory'
import { DreamCard } from './DreamCard'
import { CALENDAR_PATH, dreamPath, newDreamState, returnByHistoryState } from './journal-utils'
import './journal.css'

/** 꿈 하나를 열어 보거나 새 기록을 쓰다가 '뒤로' 돌아왔을 때 되살릴 달력 상태 */
interface CalendarMemory {
  /** 이 달력이 놓여 있던 기록(history) 항목 */
  key: string
  month: string
  selected: string | null
  scrollTop: number
}
const CALENDAR_MEMORY = 'journal-calendar'

/** 꿈 달력 (/journal/calendar): 달마다 꿈을 기록한 날과 자각몽을 꾼 날을 보여 줍니다. */
export function CalendarScreen() {
  const { dreams } = useStore()
  const navigate = useNavigate()
  const location = useLocation()
  const navigationType = useNavigationType()
  // 화면을 켜 둔 채 자정이 지나도 '오늘' 표시와 누를 수 있는 날이 따라 바뀝니다. (통계 화면과 같은 방식)
  // 보고 있던 달과 고른 날짜는 그대로 둡니다.
  const today = toDateKey(useNow(60_000))
  const thisMonth = monthKeyOf(today)

  // 기록(history)에서 같은 항목으로 되돌아온 경우(꿈을 열어 보거나 쓰다가 '뒤로')에만 보던 달과 날짜를 되살립니다.
  // 일기 목록이나 통계에서 새로 들어오면 언제나 이번 달, 오늘에서 시작해요.
  const [restored] = useState<CalendarMemory | null>(() => {
    const saved = recallView<CalendarMemory>(CALENDAR_MEMORY)
    return saved !== undefined && navigationType === 'POP' && saved.key === location.key ? saved : null
  })
  const [month, setMonth] = useState<string>(restored?.month ?? thisMonth)
  const [selected, setSelected] = useState<string | null>(restored ? restored.selected : today)
  const scrollTopRef = useRef(restored?.scrollTop ?? 0)

  const stats = useMemo(() => dayStats(dreams), [dreams])
  const bounds = useMemo(() => monthBounds(stats, today), [stats, today])
  // 기억해 둔 값이 지금 범위를 벗어났으면(그사이 꿈을 지웠거나 날짜가 바뀐 경우) 그릴 때 바로잡습니다.
  const shownMonth = clampMonth(month, bounds, thisMonth)
  // 고른 날짜가 보이는 달에 없거나 더는 누를 수 없는 날이면 풉니다. 이번 달에서는 그럴 때 오늘을 고른 것으로 봐요.
  // (달을 옮길 때와 같은 규칙: 이번 달에는 늘 고른 날이 있고, 다른 달은 누르기 전까지 비어 있어요)
  const shownDay =
    selected !== null &&
    isDateKey(selected) &&
    monthKeyOf(selected) === shownMonth &&
    isDayEnabled(selected, today, stats.get(selected))
      ? selected
      : shownMonth === thisMonth
        ? today
        : null
  const rows = useMemo(() => monthMatrix(shownMonth), [shownMonth])
  const summary = useMemo(() => monthSummary(stats, shownMonth), [stats, shownMonth])
  // 저장소의 순서 그대로: 같은 날이면 나중에 적은 꿈이 먼저
  const dayDreams = useMemo(
    () => (shownDay === null ? [] : dreams.filter((d) => d.date === shownDay)),
    [dreams, shownDay],
  )

  useLayoutEffect(() => {
    const body = document.querySelector<HTMLElement>('[data-testid="calendar-screen"] .screen-body')
    if (!body) return
    if (scrollTopRef.current > 0) body.scrollTop = scrollTopRef.current
    const onScroll = (): void => {
      scrollTopRef.current = body.scrollTop
    }
    body.addEventListener('scroll', onScroll, { passive: true })
    return () => body.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const key = location.key
    // 화면을 떠나는 순간의 상태를 남깁니다. (스크롤 위치는 떠날 때의 값이 필요해서 정리 단계에서 저장)
    return () => {
      rememberView<CalendarMemory>(CALENDAR_MEMORY, {
        key,
        month: shownMonth,
        selected: shownDay,
        scrollTop: scrollTopRef.current,
      })
    }
  }, [location.key, shownMonth, shownDay])

  /** 달을 옮기면 고른 날짜를 풉니다. 이번 달로 돌아오면 오늘을 다시 골라요. */
  const goMonth = (next: string): void => {
    const target = clampMonth(next, bounds, thisMonth)
    setMonth(target)
    setSelected(target === thisMonth ? today : null)
  }
  // 라우터가 만들지 않은 첫 기록(주소로 바로 연 경우)은 key 가 'default' 예요. 그때는 되돌릴 곳이 없으니 목록으로 갑니다.
  // (history.length 는 줄어들지 않아서, 꿈을 열었다 돌아온 뒤에는 첫 기록인지 알려 주지 못해요)
  const back = (): void => {
    if (location.key !== 'default') navigate(-1)
    else navigate('/journal', { replace: true })
  }
  // 달력은 기록(history)에 그대로 남겨 두고 꿈을 엽니다. 상세의 '뒤로'·삭제는 기록을 되돌려 이 달력으로 돌아와요.
  const openDream = (id: string): void => {
    navigate(dreamPath(id), { state: returnByHistoryState(CALENDAR_PATH) })
  }
  const addDream = (date: string): void => {
    // '오늘' 은 누르는 순간의 날짜로 넘깁니다. 자정을 막 넘겨 화면의 '오늘' 이 아직 따라오지 못한
    // 잠깐 동안에 눌러도, '오늘 꿈 기록하기' 가 어제 날짜로 열리지 않아요.
    navigate('/journal/new', { state: newDreamState(date === today ? todayKey() : date) })
  }

  return (
    <Screen title="꿈 달력" back={back} noTabBar testId="calendar-screen">
      {/* 달 이동 버튼은 머리줄 밖에 둡니다. (하드웨어 뒤로 가기는 머리줄의 '뒤로' 버튼을 찾아 누릅니다) */}
      <div className="journal-cal-nav">
        <IconButton
          label="이전 달"
          data-testid="calendar-prev"
          disabled={shownMonth <= bounds.min}
          onClick={() => goMonth(addMonths(shownMonth, -1))}
        >
          <IconBack />
        </IconButton>
        <h2 className="h2" aria-live="polite" data-testid="calendar-month">
          {formatMonth(shownMonth)}
        </h2>
        <IconButton
          label="다음 달"
          data-testid="calendar-next"
          disabled={shownMonth >= bounds.max}
          onClick={() => goMonth(addMonths(shownMonth, 1))}
        >
          <IconChevron />
        </IconButton>
      </div>

      <p className="small muted center" data-testid="calendar-summary">
        {summary.dreams === 0
          ? '이 달에는 기록한 꿈이 없어요.'
          : `꿈 ${summary.dreams}편 · 자각몽 ${summary.lucid}회 · 기록한 날 ${summary.days}일`}
      </p>

      <div className="journal-cal-wrap">
        <table className="journal-cal" aria-label={`${formatMonth(shownMonth)} 달력`} data-testid="calendar-grid">
          <thead>
            <tr>
              {WEEKDAY_SHORT.map((name, i) => (
                <th key={name} scope="col" abbr={WEEKDAY_LONG[i]}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((key, column) => {
                  if (key === null) return <td key={column} />
                  const stat = stats.get(key)
                  return (
                    <td key={key}>
                      <button
                        type="button"
                        className={key === today ? 'journal-cal-day journal-cal-today' : 'journal-cal-day'}
                        aria-label={dayLabel(key, stat, today)}
                        aria-pressed={key === shownDay}
                        aria-current={key === today ? 'date' : undefined}
                        disabled={!isDayEnabled(key, today, stat)}
                        data-testid="calendar-day"
                        data-date={key}
                        onClick={() => setSelected(key)}
                      >
                        <span className="journal-cal-num">{Number(key.slice(8))}</span>
                        <span className="journal-cal-marks" aria-hidden="true">
                          {stat ? (
                            <span className="journal-cal-count" data-testid="calendar-day-count">
                              {stat.count}
                            </span>
                          ) : null}
                          {stat && stat.lucid > 0 ? (
                            <span className="journal-cal-lucid" data-testid="calendar-day-lucid" />
                          ) : null}
                        </span>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tiny faint center" data-testid="calendar-legend">
        숫자는 그날 기록한 꿈의 수, <span className="journal-cal-lucid" aria-hidden="true" /> 금색 점은 자각몽을 꾼
        날이에요.
      </p>

      <section className="stack" data-testid="calendar-day-panel">
        {shownDay === null ? (
          <p className="small muted center" data-testid="calendar-day-hint">
            날짜를 누르면 그날 기록한 꿈을 볼 수 있어요.
          </p>
        ) : (
          <>
            <h2 className="h3" aria-live="polite" data-testid="calendar-day-title">
              {/* 올해가 아닌 날짜에는 연도를 함께 적습니다. (일기 목록의 날짜 표시와 같은 방식) */}
              {shownDay === today
                ? `오늘 · ${formatDate(shownDay)}`
                : formatDate(shownDay, shownDay.slice(0, 4) !== today.slice(0, 4))}
              {dayDreams.length > 0 ? ` · 꿈 ${dayDreams.length}편` : ''}
            </h2>
            {dayDreams.length === 0 ? (
              <p className="small muted" data-testid="calendar-day-empty">
                {shownDay === today ? '오늘은 아직 기록한 꿈이 없어요.' : '이날 기록한 꿈이 없어요.'}
              </p>
            ) : (
              dayDreams.map((dream) => <DreamCard key={dream.id} dream={dream} onOpen={openDream} />)
            )}
            {/* 오늘보다 뒤 날짜로는 기록할 수 없어요. (그런 날은 이미 적힌 꿈을 보는 것만 됩니다) */}
            {shownDay <= today ? (
              <Button
                variant={dayDreams.length === 0 ? 'primary' : 'secondary'}
                data-testid="calendar-add"
                onClick={() => addDream(shownDay)}
              >
                {dayDreams.length > 0
                  ? '이날 꿈 더 기록하기'
                  : shownDay === today
                    ? '오늘 꿈 기록하기'
                    : '이날 꿈 기록하기'}
              </Button>
            ) : null}
          </>
        )}
      </section>
    </Screen>
  )
}
