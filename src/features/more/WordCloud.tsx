import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { cloudStep } from '../../lib/calendar'
import { RECURRING_WORDS_WINDOW, type RecurringWord } from '../../lib/signFinder'
import { searchState } from '../journal/journal-utils'

/**
 * 여러 편의 꿈에 되풀이되는 낱말. 글자 크기가 나온 꿈의 편수를, 차례가 가나다순을 나타냅니다.
 * 낱말을 누르면 꿈 일기 목록을 그 낱말로 검색한 채 엽니다.
 */
export function WordCloud({ words, windowed = false }: { words: readonly RecurringWord[]; windowed?: boolean }) {
  const navigate = useNavigate()
  // 한글 음절은 코드 순서가 곧 가나다순이라, 기기의 언어 설정과 상관없이 같은 차례가 됩니다.
  const sorted = useMemo(
    () => [...words].sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0)),
    [words],
  )
  // 글이 있는 꿈이 살펴보는 수보다 많으면, 최근 꿈만 센다는 것을 문구에 밝혀요
  const scope = windowed ? `최근 꿈 ${RECURRING_WORDS_WINDOW}편 가운데 ` : ''
  if (sorted.length === 0) {
    return (
      <p className="small muted" data-testid="stats-words-empty">
        {windowed
          ? `${scope}두 편 이상에 나온 낱말이 없어요.`
          : '아직 두 편 이상의 꿈에 나온 낱말이 없어요. 꿈을 더 기록하면 되풀이되는 낱말이 여기에 모여요.'}
      </p>
    )
  }
  const min = sorted.reduce((m, w) => Math.min(m, w.count), Infinity)
  const max = sorted.reduce((m, w) => Math.max(m, w.count), 0)
  return (
    <>
      <p className="small muted" data-testid="stats-words-caption">
        {windowed ? `${scope}두 편 이상에 나온 낱말이에요.` : '두 편 이상의 꿈에 나온 낱말이에요.'} 글자가 클수록 더
        많은 꿈에 나왔어요. 누르면 그 낱말로 꿈 일기를 찾아요.
      </p>
      <ul className="more-cloud" data-testid="stats-word-cloud">
        {sorted.map((w) => (
          <li key={w.word}>
            <button
              type="button"
              className="more-cloud-word"
              data-testid="stats-word"
              data-step={cloudStep(w.count, min, max)}
              data-count={w.count}
              aria-label={
                windowed
                  ? `${w.word}, 최근 ${RECURRING_WORDS_WINDOW}편 중 꿈 ${w.count}편에 나옴`
                  : `${w.word}, 꿈 ${w.count}편에 나옴`
              }
              onClick={() => navigate('/journal', { state: searchState(w.word) })}
            >
              {w.word}
            </button>
          </li>
        ))}
      </ul>
      <p className="tiny muted" data-testid="stats-words-note">
        낱말은 글에서 자동으로 골라낸 것이라, 빠지거나 잘못 나뉜 것이 있을 수 있어요.
      </p>
    </>
  )
}
