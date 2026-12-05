import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ToastHost } from '../../components/ui'
import { __resetStoreForTests, actions, getState } from '../../lib/store'
import { stopSpeaking, type SpeechRecord } from '../../lib/tts'
import { SettingsScreen } from './SettingsScreen'

type W = Window & { __lucidSpeech?: SpeechRecord[]; __lucidSpeechSettingsOpened?: number }

const MODE_KEY = 'lucid.test.speech'

function spoken(): SpeechRecord[] {
  return (window as W).__lucidSpeech ?? []
}

async function open(mode: string | null) {
  if (mode !== null) localStorage.setItem(MODE_KEY, mode)
  const view = render(
    <MemoryRouter>
      <SettingsScreen />
      <ToastHost />
    </MemoryRouter>,
  )
  await act(async () => {})
  return view
}

beforeEach(() => {
  localStorage.clear()
  __resetStoreForTests()
  ;(window as W).__lucidSpeech = []
  ;(window as W).__lucidSpeechSettingsOpened = 0
})
afterEach(() => {
  cleanup()
  stopSpeaking()
})

describe('설정: 음성 안내', () => {
  it('진동 구역 바로 다음에 있고, 처음에는 꺼져 있어요', async () => {
    await open('korean')
    const section = screen.getByTestId('settings-voice')
    expect(within(section).getByText('음성 안내')).toBeInTheDocument()
    expect(within(section).getByText('눈 감고 듣는 음성 안내')).toBeInTheDocument()
    const haptics = screen.getByTestId('settings-haptics')
    expect(haptics.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByTestId('settings-voice-toggle')).toHaveAttribute('aria-checked', 'false')
    expect(getState().settings.voiceGuide).toBe(false)
    expect(spoken()).toHaveLength(0)
  })

  it('한국어 음성이 있으면 켜고 끌 수 있고, 들어 보기로 미리 들을 수 있어요', async () => {
    const user = userEvent.setup()
    await open('korean')
    expect(screen.getByTestId('settings-voice-status')).toHaveTextContent('이 휴대폰의 한국어 음성으로 읽어 드려요')
    expect(screen.getByTestId('settings-voice-status')).toHaveTextContent('미디어 음량')
    expect(screen.queryByTestId('settings-voice-open')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('settings-voice-toggle'))
    expect(getState().settings.voiceGuide).toBe(true)
    expect(screen.getByTestId('settings-voice-toggle')).toHaveAttribute('aria-checked', 'true')
    // 스위치를 켜는 것만으로는 아무 말도 하지 않아요.
    expect(spoken()).toHaveLength(0)

    await user.click(screen.getByTestId('settings-voice-test'))
    expect(spoken()).toHaveLength(1)
    expect(spoken()[0].end).toBe('speaking')
    expect(screen.getByTestId('settings-voice-test')).toHaveTextContent('멈추기')
    await user.click(screen.getByTestId('settings-voice-test'))
    expect(spoken()[0].end).toBe('cancelled')
    expect(screen.getByTestId('settings-voice-test')).toHaveTextContent('들어 보기')
    await act(async () => {})
    // 직접 멈춘 것은 실패가 아니에요.
    expect(screen.queryByText(/음성을 읽지 못했어요/)).not.toBeInTheDocument()

    await user.click(screen.getByTestId('settings-voice-toggle'))
    expect(getState().settings.voiceGuide).toBe(false)
  })

  it('들어 보기는 스위치가 꺼져 있어도 쓸 수 있고, 다시 누르면 처음부터 읽어요', async () => {
    const user = userEvent.setup()
    await open('korean')
    await user.click(screen.getByTestId('settings-voice-test'))
    await user.click(screen.getByTestId('settings-voice-test'))
    await user.click(screen.getByTestId('settings-voice-test'))
    expect(spoken().map((r) => r.end)).toEqual(['cancelled', 'speaking'])
    expect(spoken()[1].text).toBe(spoken()[0].text)
    expect(screen.getByTestId('settings-voice-test')).toHaveTextContent('멈추기')
    expect(getState().settings.voiceGuide).toBe(false)
  })

  it('화면을 떠나면 들어 보던 소리를 멈춰요', async () => {
    const user = userEvent.setup()
    const view = await open('korean')
    await user.click(screen.getByTestId('settings-voice-test'))
    expect(spoken()[0].end).toBe('speaking')
    view.unmount()
    expect(spoken()[0].end).toBe('cancelled')
  })

  it('한국어 음성이 없으면 이유를 알려 주고 휴대폰 음성 설정을 열 수 있어요', async () => {
    const user = userEvent.setup()
    await open('no-korean')
    const status = screen.getByTestId('settings-voice-status')
    expect(status).toHaveTextContent('한국어 음성을 찾지 못했어요')
    expect(status).toHaveTextContent('소리와 진동, 화면 글자로 안내해요')
    expect(status).toHaveClass('muted')
    expect(screen.queryByTestId('settings-voice-test')).not.toBeInTheDocument()
    // 켜 두었는데 쓸 수 없다면 눈에 띄게 알려요. (스위치는 그대로 켜 둘 수 있어요)
    await user.click(screen.getByTestId('settings-voice-toggle'))
    expect(getState().settings.voiceGuide).toBe(true)
    expect(screen.getByTestId('settings-voice-status')).toHaveClass('more-danger-text')

    await user.click(screen.getByTestId('settings-voice-open'))
    expect((window as W).__lucidSpeechSettingsOpened).toBe(1)
    expect(screen.queryByText(/음성 설정을 열지 못했어요/)).not.toBeInTheDocument()
    // 설정에 다녀와서 음성이 생겼다면 다시 확인해요.
    localStorage.setItem(MODE_KEY, 'korean')
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await screen.findByTestId('settings-voice-test')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-voice-open')).not.toBeInTheDocument()
    expect(screen.getByTestId('settings-voice-status')).toHaveTextContent('이 휴대폰의 한국어 음성으로 읽어 드려요')
  })

  it('음성 설정을 열지 못하면 어디서 찾는지 알려 줘요', async () => {
    const user = userEvent.setup()
    await open('no-korean')
    // 버튼이 보이는 동안 음성 엔진이 사라진 경우
    localStorage.removeItem(MODE_KEY)
    await user.click(screen.getByTestId('settings-voice-open'))
    expect(await screen.findByText(/음성 설정을 열지 못했어요/)).toBeInTheDocument()
    expect((window as W).__lucidSpeechSettingsOpened).toBe(0)
  })

  it('쓸 수 없는 환경에서는 그 사실만 알려 줘요', async () => {
    await open(null)
    expect(screen.getByTestId('settings-voice-status')).toHaveTextContent('이 환경에서는 음성 안내를 쓸 수 없어요')
    expect(screen.queryByTestId('settings-voice-test')).not.toBeInTheDocument()
    expect(screen.queryByTestId('settings-voice-open')).not.toBeInTheDocument()
    // 스위치는 남아 있어요: 다른 기기에서 가져온 백업의 값을 여기서도 끌 수 있어야 해요.
    actions.updateSettings({ voiceGuide: true })
    await act(async () => {})
    expect(screen.getByTestId('settings-voice-toggle')).toHaveAttribute('aria-checked', 'true')
  })

  it('읽지 못하면 알려 주고, 버튼은 다시 들어 보기로 돌아가요', async () => {
    const user = userEvent.setup()
    await open('fail')
    await user.click(screen.getByTestId('settings-voice-test'))
    expect(await screen.findByText(/음성을 읽지 못했어요/)).toBeInTheDocument()
    expect(screen.getByTestId('settings-voice-test')).toHaveTextContent('들어 보기')
    expect(spoken()).toHaveLength(1)
  })

  it('끝났다는 소식이 오지 않아도 멈추기를 누르면 바로 되돌아와요', async () => {
    const user = userEvent.setup()
    await open('hang')
    await user.click(screen.getByTestId('settings-voice-test'))
    expect(screen.getByTestId('settings-voice-test')).toHaveTextContent('멈추기')
    await user.click(screen.getByTestId('settings-voice-test'))
    expect(screen.getByTestId('settings-voice-test')).toHaveTextContent('들어 보기')
    expect(spoken()[0].end).toBe('cancelled')
    await act(async () => {})
    expect(screen.queryByText(/음성을 읽지 못했어요/)).not.toBeInTheDocument()
  })
})
