// 앱에서 쓰는 모든 소리를 합성해서 WAV 로 저장합니다. (외부 음원 없이 직접 생성)
//   node scripts/gen-sounds.mjs
// 출력: public/sounds/*.wav (앱 안 재생용), android/app/src/main/res/raw/*.wav (알림음)
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WEB_DIR = join(ROOT, 'public', 'sounds')
const RAW_DIR = join(ROOT, 'android', 'app', 'src', 'main', 'res', 'raw')
let SR = 22050

function buffer(seconds) {
  return new Float32Array(Math.round(seconds * SR))
}

/** 종소리 같은 음 하나를 buf 의 start(초) 위치에 더합니다. */
function addBell(buf, start, freq, { amp = 0.5, decay = 0.4, dur = 1.2, attack = 0.008 } = {}) {
  const s0 = Math.round(start * SR)
  const n = Math.round(dur * SR)
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    const t = i / SR
    const env = Math.min(1, t / attack) * Math.exp(-t / decay)
    const v =
      Math.sin(2 * Math.PI * freq * t) +
      0.32 * Math.sin(2 * Math.PI * freq * 2 * t) * Math.exp(-t / (decay * 0.6)) +
      0.12 * Math.sin(2 * Math.PI * freq * 3 * t) * Math.exp(-t / (decay * 0.4))
    buf[s0 + i] += amp * env * v
  }
}

/** 부드럽게 시작하고 끝나는 순음(beep)을 더합니다. */
function addTone(buf, start, freq, dur, amp) {
  const s0 = Math.round(start * SR)
  const n = Math.round(dur * SR)
  const edge = Math.min(n / 2, Math.round(0.03 * SR))
  for (let i = 0; i < n && s0 + i < buf.length; i++) {
    let env = 1
    if (i < edge) env = 0.5 - 0.5 * Math.cos((Math.PI * i) / edge)
    else if (i > n - edge) env = 0.5 - 0.5 * Math.cos((Math.PI * (n - i)) / edge)
    buf[s0 + i] += amp * env * Math.sin((2 * Math.PI * freq * i) / SR)
  }
}

function normalize(buf, peak) {
  let max = 0
  for (const v of buf) max = Math.max(max, Math.abs(v))
  if (max === 0) return buf
  const k = peak / max
  for (let i = 0; i < buf.length; i++) buf[i] *= k
  return buf
}

function wav(buf, rate = SR) {
  const data = Buffer.alloc(buf.length * 2)
  for (let i = 0; i < buf.length; i++) {
    const v = Math.max(-1, Math.min(1, buf[i]))
    data.writeInt16LE(Math.round(v * 32767), i * 2)
  }
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

// 1) 현실 확인 알림: 맑은 두 음 차임
function realityCheckChime() {
  const b = buffer(1.6)
  addBell(b, 0.0, 880.0, { amp: 0.5, decay: 0.38, dur: 1.2 })
  addBell(b, 0.22, 1318.5, { amp: 0.42, decay: 0.42, dur: 1.3 })
  return normalize(b, 0.55)
}

// 2) 루시드 신호 (TLR): 점점 높아지는 세 번의 순음 비프 400→600→800Hz, 약 0.65초.
//    Konkoly 등(2024)의 스마트폰 앱 연구에서 쓴 신호와 같은 형태입니다.
function addCueTriple(buf, t0, amp) {
  addTone(buf, t0, 400, 0.17, amp)
  addTone(buf, t0 + 0.24, 600, 0.17, amp)
  addTone(buf, t0 + 0.48, 800, 0.17, amp)
}

// 잠들기 전 훈련에서 앱이 재생하는 신호 1회
function cueSingle() {
  const b = buffer(0.8)
  addCueTriple(b, 0.05, 1)
  return normalize(b, 0.6)
}

// 밤에 알림으로 울리는 신호 묶음: 25초 간격으로 3번, 조금씩 커집니다. (용량을 위해 8kHz)
function cueEpisode(peak) {
  const prev = SR
  SR = 8000
  const b = buffer(51.5)
  addCueTriple(b, 0.3, 0.7)
  addCueTriple(b, 25.3, 0.85)
  addCueTriple(b, 50.3, 1)
  const out = { data: normalize(b, peak), rate: SR }
  SR = prev
  return out
}

// 3) WBTB 알람: 30초 동안 서서히 커지는 부드러운 아르페지오
function wbtbAlarm() {
  const total = 30
  const b = buffer(total)
  const notes = [523.25, 659.25, 783.99, 1046.5]
  for (let t0 = 0; t0 < total - 1.5; t0 += 2.4) {
    const gain = 0.18 + 0.82 * Math.min(1, t0 / 18)
    notes.forEach((f, i) => addBell(b, t0 + i * 0.26, f, { amp: 0.45 * gain, decay: 0.5, dur: 1.4 }))
  }
  return normalize(b, 0.8)
}

// 4) 틱: 눈 감고 하는 세션의 단계 신호
function tick() {
  const b = buffer(0.18)
  addBell(b, 0, 1046.5, { amp: 0.6, decay: 0.035, dur: 0.16, attack: 0.002 })
  return normalize(b, 0.45)
}

// 5) 종: 세션 시작/끝
function bell() {
  const b = buffer(3.2)
  addBell(b, 0, 432, { amp: 0.6, decay: 0.9, dur: 3.1, attack: 0.01 })
  addBell(b, 0, 648, { amp: 0.18, decay: 0.7, dur: 2.6, attack: 0.01 })
  return normalize(b, 0.6)
}

const episode = { soft: cueEpisode(0.07), medium: cueEpisode(0.2), loud: cueEpisode(0.6) }

// web: 앱 안 재생용(public/sounds), raw: 안드로이드 알림음(res/raw)
const sounds = [
  { name: 'lucid_rc.wav', data: realityCheckChime(), web: true, raw: true },
  { name: 'lucid_wbtb.wav', data: wbtbAlarm(), web: true, raw: true },
  { name: 'lucid_cue_soft.wav', data: episode.soft.data, rate: episode.soft.rate, web: false, raw: true },
  { name: 'lucid_cue_medium.wav', data: episode.medium.data, rate: episode.medium.rate, web: false, raw: true },
  { name: 'lucid_cue_loud.wav', data: episode.loud.data, rate: episode.loud.rate, web: false, raw: true },
  { name: 'cue.wav', data: cueSingle(), web: true, raw: false },
  { name: 'tick.wav', data: tick(), web: true, raw: false },
  { name: 'bell.wav', data: bell(), web: true, raw: false },
]

mkdirSync(WEB_DIR, { recursive: true })
mkdirSync(RAW_DIR, { recursive: true })
for (const { name, data, rate, web, raw } of sounds) {
  const file = wav(data, rate ?? SR)
  if (web) writeFileSync(join(WEB_DIR, name), file)
  if (raw) writeFileSync(join(RAW_DIR, name), file)
  console.log(`${name}  ${(file.length / 1024).toFixed(0)} KB  ${web ? 'web ' : ''}${raw ? 'raw' : ''}`)
}
