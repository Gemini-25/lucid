package com.lucid.dreamapp;

import android.app.Activity;
import android.content.Intent;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 웹 코드(src/lib/platform.ts, src/lib/tts.ts)에서 호출하는 작은 네이티브 기능 모음.
 * - keepAwake / allowSleep: 안내 세션 중 화면이 꺼지지 않게 합니다.
 * - tts*: 눈을 감고 하는 세션의 안내 문장을 한국어 음성으로 읽습니다. (휴대폰에 설치된 TTS 엔진 사용)
 *   읽기 시작하면 "ttsStart" 이벤트로 ttsSpeak 에 받은 token 을 돌려줍니다.
 */
@CapacitorPlugin(name = "LucidNative")
public class LucidNativePlugin extends Plugin {

    @PluginMethod
    public void keepAwake(PluginCall call) {
        setKeepScreenOn(true);
        call.resolve();
    }

    @PluginMethod
    public void allowSleep(PluginCall call) {
        setKeepScreenOn(false);
        call.resolve();
    }

    private void setKeepScreenOn(final boolean on) {
        final Activity activity = getActivity();
        if (activity == null) {
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                if (on) {
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            } catch (Exception ignored) {
                // 화면 유지 실패는 치명적이지 않으므로 무시합니다.
            }
        });
    }

    // ------------------------------------------------------------------ TTS (음성 안내)
    //
    // 스레드 규칙
    //  - 아래 "tts 스레드 전용" 필드는 전용 HandlerThread("LucidTts") 에서만 읽고 씁니다.
    //    @PluginMethod(Capacitor 플러그인 스레드), 생명주기 훅(메인 스레드), OnInitListener(생성자 안/메인/바인더 스레드),
    //    UtteranceProgressListener(바인더 스레드)는 모두 post() 로 넘기기만 합니다.
    //    (예외: 플러그인이 정리돼 post() 할 곳이 없을 때, 늦게 연결된 인스턴스는 OnInitListener 가 그 자리에서 닫습니다.)
    //  - 나중에 보내는 PluginCall 응답은 메인 스레드에서 보냅니다 (finish()). "ttsStart" 이벤트도 같은 순서로 보냅니다 (notifyStart()).
    //  - 어떤 경로에서도 예외가 밖으로 나가지 않게 합니다. (플러그인 메서드에서 예외가 나가면 Capacitor 가 다시 던집니다.)
    //
    // 약속
    //  - ttsSpeak 요청은 반드시, 정확히 한 번 응답합니다: 끝까지 읽음 / 오류 / 새 요청에 밀림 / ttsStop / 앱이 가려짐 /
    //    엔진 없음·연결 끊김 / 시간 초과 / 플러그인 정리 가운데 먼저 일어난 것으로.
    //  - 기기 안에 설치돼 있고 네트워크가 필요 없는 한국어 음성으로만 읽습니다. 그런 음성임을 확인할 수 없으면 읽지 않습니다.
    //    (기록은 기기 안에만 둔다는 약속 때문입니다. 사용자가 적은 다짐 문구도 읽기 때문이에요.)

    private static final int ST_NONE = 0;
    private static final int ST_INIT = 1;
    private static final int ST_READY = 2;
    private static final int ST_FAILED = 3;

    /** 엔진 연결(onInit)을 기다리는 최대 시간 */
    private static final long INIT_TIMEOUT_MS = 6_000;
    /** 연결 실패 뒤 이 시간 안에는 다시 시도하지 않고 바로 "없음"으로 답합니다. */
    private static final long RETRY_AFTER_FAIL_MS = 5_000;
    /**
     * 마지막으로 쓴 뒤 이만큼 지나면 엔진과의 연결을 끊습니다. (음성 안내를 쓰지 않는 동안 엔진을 붙잡아 두지 않게)
     * 너무 짧으면 안내 화면을 읽는 사이에 끊겨서, 세션의 첫 문장이 다시 연결하느라 늦어질 수 있습니다.
     */
    private static final long IDLE_RELEASE_MS = 5 * 60_000;
    /**
     * 읽는 빠르기: 엔진의 보통 속도. 웹 쪽의 시간 계산(문장이 제 칸 안에 끝나는지, 언제 실패로 볼지)이 이 속도를 전제로 합니다.
     * 그래서 휴대폰 설정의 "말하기 속도"는 따르지 않습니다.
     */
    private static final float SPEECH_RATE = 1.0f;

    private final Handler main = new Handler(Looper.getMainLooper());
    /** 액티비티가 멈춰 있는지(화면 꺼짐·다른 앱). 메인 스레드에서 쓰고 tts 스레드에서 읽습니다. */
    private volatile boolean inBackground = false;
    private final Object threadLock = new Object();
    private HandlerThread ttsThread; // threadLock 으로 보호
    private Handler ttsHandler; // threadLock 으로 보호 (한 번 만들어지면 바뀌지 않음)
    private boolean destroyed; // threadLock 으로 보호

    // --- tts 스레드 전용 ---
    private TextToSpeech tts;
    private int state = ST_NONE;
    /** TextToSpeech 인스턴스를 만들거나 버릴 때마다 1 증가. 예전 인스턴스에서 늦게 온 콜백을 걸러냅니다. */
    private int generation = 0;
    private boolean korean = false;
    private long failedAt = 0;
    private final List<Runnable> waiters = new ArrayList<>();
    private PluginCall speakCall = null;
    private String speakId = null;
    /** 웹 쪽이 ttsSpeak 에 넘긴 token. 이 발화를 읽기 시작하면 "ttsStart" 이벤트로 돌려줍니다. 없으면 null */
    private String speakToken = null;
    private Runnable speakTimeout = null;
    private int seq = 0;
    /** 플러그인 정리(handleOnDestroy)가 끝났는지. 그 뒤에 실행되는 작업은 엔진을 새로 만들지 않습니다. */
    private boolean closed = false;

    private final Runnable idleRelease = guard(() -> {
        if (isBusy()) {
            touch(); // 아직 쓰는 중이면 조금 뒤에 다시 봅니다.
        } else {
            releaseIfIdle();
        }
    });

    /** { available, korean } */
    @PluginMethod
    public void ttsStatus(final PluginCall call) {
        boolean posted;
        try {
            posted = post(() -> withEngine(() -> {
                try {
                    if (state == ST_READY && tts != null && !korean) {
                        korean = selectKorean(); // 그사이 음성 데이터가 설치됐을 수 있습니다.
                    }
                } catch (RuntimeException e) {
                    engineFailed(generation);
                }
                finish(call, statusObject());
            }), true);
        } catch (RuntimeException e) {
            posted = false;
        }
        if (!posted) {
            finish(call, status(false, false));
        }
    }

    /**
     * { text, token? } 를 읽고, 끝나면 { completed, reason? } 로 응답합니다.
     * 끝까지 읽었을 때만 completed=true. 그렇지 않은 모든 경우에도 completed=false 와 까닭(reason)으로 반드시 응답합니다.
     * token 을 주면, 엔진이 이 발화를 읽기 시작할 때(UtteranceProgressListener.onStart) "ttsStart" 이벤트 { token } 을 보냅니다.
     * 웹 쪽은 이것으로 "엔진이 말을 시작조차 못 한 것"과 "끝났다는 소식만 늦은 것"을 가립니다.
     * reason: superseded | stopped | background | destroyed (우리 쪽에서 끊음)
     *         no-engine | no-korean | engine | timeout | invalid | interrupted | error | error:<코드> (읽지 못함)
     */
    @PluginMethod
    public void ttsSpeak(final PluginCall call) {
        final String text;
        final String token;
        try {
            text = call.getString("text");
            token = call.getString("token");
        } catch (RuntimeException e) {
            finish(call, speakResult(false, "invalid"));
            return;
        }
        boolean posted;
        try {
            posted = post(() -> speak(call, text, token), true);
        } catch (RuntimeException e) {
            posted = false;
        }
        if (!posted) {
            finish(call, speakResult(false, "destroyed"));
        }
    }

    @PluginMethod
    public void ttsStop(PluginCall call) {
        try {
            post(() -> {
                stopQuietly();
                resolveSpeak(false, "stopped");
            }, false);
        } catch (RuntimeException ignored) {
            // 무시
        }
        call.resolve();
    }

    /** 시스템의 TTS 설정(없으면 엔진의 음성 데이터 설치 화면)을 엽니다. { opened } */
    @PluginMethod
    public void ttsOpenSettings(final PluginCall call) {
        Activity found;
        try {
            found = getActivity();
        } catch (RuntimeException e) {
            found = null;
        }
        final Activity activity = found;
        if (activity == null) {
            finish(call, opened(false));
            return;
        }
        // 화면을 여는 일과 그 응답은 메인 스레드에서 합니다.
        main.post(() -> {
            // com.android.settings.TTS_SETTINGS 는 공개 SDK 상수가 아닙니다(AOSP 설정 앱의 인텐트 필터).
            // 제조사가 뺐을 수 있으므로, 실패하면 문서화된 ACTION_INSTALL_TTS_DATA 로 넘어갑니다.
            boolean opened =
                tryStart(activity, new Intent("com.android.settings.TTS_SETTINGS")) ||
                tryStart(activity, new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA));
            try {
                call.resolve(opened(opened));
            } catch (RuntimeException ignored) {
                // WebView 가 이미 정리된 경우 등
            }
        });
    }

    private static JSObject opened(boolean opened) {
        JSObject out = new JSObject();
        out.put("opened", opened);
        return out;
    }

    private static boolean tryStart(Activity activity, Intent intent) {
        try {
            activity.startActivity(intent);
            return true;
        } catch (RuntimeException e) {
            // ActivityNotFoundException(처리할 앱 없음), SecurityException(내보내지 않은 화면) 등
            return false;
        }
    }

    /**
     * 화면이 꺼지거나 다른 앱으로 넘어가면 읽던 것을 멈추고, 돌아올 때까지 새로 읽지 않으며, 엔진과의 연결도 놓아 둡니다.
     * 돌아와서 다시 쓸 때 새로 연결하므로, 그사이 휴대폰의 음성 설정에서 바뀐 것(새로 받은 한국어 음성 등)도 그때 반영됩니다.
     */
    @Override
    protected void handleOnStop() {
        inBackground = true;
        try {
            post(() -> {
                stopQuietly();
                resolveSpeak(false, "background");
                releaseIfIdle();
            }, false);
        } catch (RuntimeException ignored) {
            // 무시
        }
    }

    @Override
    protected void handleOnStart() {
        inBackground = false;
    }

    @Override
    protected void handleOnResume() {
        inBackground = false;
    }

    @Override
    protected void handleOnDestroy() {
        final HandlerThread thread;
        final Handler handler;
        synchronized (threadLock) {
            if (destroyed) {
                return;
            }
            destroyed = true;
            thread = ttsThread;
            handler = ttsHandler;
        }
        if (thread == null || handler == null) {
            return;
        }
        handler.post(guard(() -> {
            closed = true;
            resolveSpeak(false, "destroyed");
            flushWaiters(); // 엔진을 기다리던 요청들이 "없음"으로 응답합니다.
            releaseTts();
            state = ST_NONE;
        }));
        thread.quitSafely(); // 이미 넣어 둔 작업(위의 정리 포함)까지 처리하고 끝납니다.
    }

    // ---- 아래는 모두 tts 스레드에서만 호출 (post / guard / finish 와 static 메서드 제외) ----

    /** tts 스레드에서 실행. 플러그인이 이미 정리됐으면(또는 create=false 인데 아직 TTS 를 쓴 적이 없으면) false */
    private boolean post(Runnable task, boolean create) {
        final Handler handler;
        synchronized (threadLock) {
            if (destroyed) {
                return false;
            }
            if (ttsThread == null) {
                if (!create) {
                    return false;
                }
                ttsThread = new HandlerThread("LucidTts");
                ttsThread.start();
                ttsHandler = new Handler(ttsThread.getLooper());
            }
            handler = ttsHandler;
        }
        return handler.post(guard(task));
    }

    /** 엔진 호출에서 예외가 나도 앱이 죽지 않게 하고, 엔진을 버린 뒤 기다리던 요청을 모두 끝냅니다. */
    private Runnable guard(final Runnable task) {
        return () -> {
            try {
                task.run();
            } catch (RuntimeException e) {
                try {
                    engineFailed(generation);
                } catch (RuntimeException ignored) {
                    // 무시
                }
            }
        };
    }

    /** 응답은 메인 스레드에서 보냅니다. */
    private void finish(final PluginCall call, final JSObject data) {
        main.post(() -> {
            try {
                call.resolve(data);
            } catch (RuntimeException ignored) {
                // WebView 가 이미 정리된 경우 등
            }
        });
    }

    private void speak(final PluginCall call, final String text, final String token) {
        // 새 요청이 오면 기다리던 이전 요청은 "밀려남"으로 끝냅니다. (소리는 아래 QUEUE_FLUSH 가 끊습니다)
        resolveSpeak(false, "superseded");
        // 이 요청을 먼저 맡아 둡니다. 여기서부터는 어떤 경로로든(뜻밖의 예외로 guard 가 엔진을 버리는 경우까지)
        // resolveSpeak 가 이 요청에 응답합니다.
        final String id = "lucid-" + (++seq);
        speakCall = call;
        speakId = id;
        speakToken = token;
        if (closed) {
            resolveSpeak(false, "destroyed");
            return;
        }
        if (text == null || text.trim().isEmpty() || text.length() > TextToSpeech.getMaxSpeechInputLength()) {
            stopQuietly(); // 밀려난 앞 문장의 소리도 멈춥니다.
            resolveSpeak(false, "invalid");
            return;
        }
        if (inBackground) {
            // 앱이 가려진 뒤에도 웹 쪽 타이머가 얼마 동안 돌 수 있습니다. 그동안 온 요청은 읽지 않습니다.
            stopQuietly();
            resolveSpeak(false, "background");
            return;
        }
        speakTimeout = guard(() -> {
            if (id.equals(speakId)) {
                stopQuietly();
                resolveSpeak(false, "timeout");
            }
        });
        ttsHandler.postDelayed(speakTimeout, speakTimeoutMs(text));
        withEngine(() -> {
            if (!id.equals(speakId)) {
                return; // 엔진을 기다리는 동안 밀려났거나 멈췄습니다. (이미 응답함)
            }
            if (state != ST_READY || tts == null) {
                resolveSpeak(false, "no-engine");
                return;
            }
            if (!korean) {
                resolveSpeak(false, "no-korean");
                return;
            }
            int queued;
            try {
                queued = tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), id);
            } catch (RuntimeException e) {
                queued = TextToSpeech.ERROR;
            }
            if (queued != TextToSpeech.SUCCESS) {
                // 엔진과의 연결이 끊긴 경우(엔진 업데이트·강제 종료 등). 버리고 다음 요청 때 새로 연결합니다.
                engineFailed(generation); // 기다리던 이 요청도 { completed:false, reason:"engine" } 으로 끝납니다.
                // 연결이 끊긴 것이므로 다음 요청은 기다리지 않고 바로 새로 연결합니다. (5초 쉬는 것은 연결 자체가 안 될 때만)
                failedAt = 0;
            }
        });
    }

    /** 엔진이 준비되면(또는 준비에 실패하면) then 을 실행합니다. then 은 state 를 직접 확인해야 합니다. */
    private void withEngine(Runnable then) {
        if (closed) {
            then.run(); // 정리된 뒤에는 엔진을 새로 만들지 않습니다. (state 는 ST_NONE)
            return;
        }
        touch();
        if (state == ST_READY) {
            then.run();
            return;
        }
        if (state == ST_FAILED && SystemClock.elapsedRealtime() - failedAt < RETRY_AFTER_FAIL_MS) {
            then.run();
            return;
        }
        waiters.add(then);
        if (state != ST_INIT) {
            startEngine();
        }
    }

    private void startEngine() {
        state = ST_INIT;
        final int gen = ++generation;
        // 리스너가 자기 인스턴스를 알 수 있게 담아 둡니다. 시간 초과·정리로 버린 뒤에 늦게 연결되면 그 인스턴스를 닫아야 하니까요.
        // (안드로이드 12+ 에서는 연결 중에 부른 shutdown() 이 연결을 끊지 못하고, 연결이 끝나면 onInit(SUCCESS) 가 그대로 옵니다)
        final AtomicReference<TextToSpeech> self = new AtomicReference<>();
        TextToSpeech created;
        try {
            // 실패하면 생성자가 끝나기도 전에 onInit(ERROR) 가 불릴 수 있습니다(문서에 명시).
            // 항상 post 로 넘기므로, 아래에서 tts 필드에 넣은 뒤에 처리됩니다.
            created = new TextToSpeech(getContext().getApplicationContext(), (status) -> {
                if (!post(() -> onInit(gen, status, self.get()), false) && status == TextToSpeech.SUCCESS) {
                    shutdownQuietly(self.get()); // 플러그인이 이미 정리됐습니다.
                }
            });
        } catch (RuntimeException e) {
            created = null;
        }
        self.set(created);
        tts = created;
        if (created == null) {
            engineFailed(gen);
            return;
        }
        ttsHandler.postDelayed(
            guard(() -> {
                if (gen == generation && state == ST_INIT) {
                    engineFailed(gen);
                }
            }),
            INIT_TIMEOUT_MS
        );
    }

    private void onInit(int gen, int status, TextToSpeech instance) {
        if (gen != generation || state != ST_INIT) {
            if (status == TextToSpeech.SUCCESS && instance != null && instance != tts) {
                shutdownQuietly(instance); // 시간 초과·정리로 버린 뒤에 늦게 연결된 인스턴스. 이번에는 정말 연결을 끊습니다.
            }
            return;
        }
        if (status != TextToSpeech.SUCCESS || tts == null) {
            engineFailed(gen);
            return;
        }
        tts.setOnUtteranceProgressListener(new Progress(gen));
        // 앱 안의 다른 소리(WebView 의 <audio>)와 같은 "미디어" 음량으로 조절되게 합니다.
        tts.setAudioAttributes(
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
        );
        tts.setSpeechRate(SPEECH_RATE);
        korean = selectKorean();
        state = ST_READY;
        flushWaiters();
    }

    /** 한국어 음성을 고릅니다. 기기 안에 설치돼 있고 네트워크가 필요 없는 한국어 음성으로 읽게 됐을 때만 true */
    private boolean selectKorean() {
        int result = tts.setLanguage(Locale.KOREA);
        if (result < TextToSpeech.LANG_AVAILABLE) {
            result = tts.setLanguage(Locale.KOREAN);
        }
        if (result < TextToSpeech.LANG_AVAILABLE) {
            return false; // LANG_MISSING_DATA(-1) 또는 LANG_NOT_SUPPORTED(-2)
        }
        if (acceptable(tts.getVoice())) {
            return true;
        }
        // 기본 한국어 음성이 네트워크용이거나 아직 내려받지 않은 것이면, 설치된 오프라인 음성 가운데 가장 좋은 것을 찾습니다.
        Voice best = null;
        Set<Voice> voices = tts.getVoices();
        if (voices != null) {
            for (Voice voice : voices) {
                if (acceptable(voice) && (best == null || better(voice, best))) {
                    best = voice;
                }
            }
        }
        return best != null && tts.setVoice(best) == TextToSpeech.SUCCESS;
    }

    /** 한국어이고, 기기에 설치돼 있고, 네트워크가 필요 없는 음성인지. 알 수 없으면(null) false */
    private static boolean acceptable(Voice voice) {
        if (voice == null || !isKorean(voice.getLocale()) || voice.isNetworkConnectionRequired()) {
            return false;
        }
        Set<String> features = voice.getFeatures();
        return features == null || !features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
    }

    private static boolean better(Voice a, Voice b) {
        if (a.getQuality() != b.getQuality()) {
            return a.getQuality() > b.getQuality();
        }
        // 같은 품질이면 이름 순으로 골라, 매번 같은 음성이 되게 합니다.
        String an = a.getName();
        String bn = b.getName();
        return an != null && bn != null && an.compareTo(bn) < 0;
    }

    private static boolean isKorean(Locale locale) {
        if (locale == null) {
            return false;
        }
        String language = locale.getLanguage();
        return "ko".equals(language) || "kor".equals(language);
    }

    /** 이 인스턴스를 버립니다. 기다리던 요청은 모두 "실패"로 끝내고, 다음 요청 때 새로 연결합니다. */
    private void engineFailed(int gen) {
        if (gen != generation) {
            return;
        }
        releaseTts();
        state = ST_FAILED;
        failedAt = SystemClock.elapsedRealtime();
        flushWaiters(); // 엔진을 기다리던 요청들이 state 를 보고 각자 "없음"으로 응답합니다.
        resolveSpeak(false, "engine"); // 이미 엔진에 넘겼던 발화가 있으면 그것도 끝냅니다.
    }

    private void releaseTts() {
        TextToSpeech old = tts;
        tts = null;
        korean = false;
        generation++; // 버린 인스턴스에서 늦게 오는 콜백을 무시합니다.
        if (old != null) {
            try {
                old.shutdown();
            } catch (RuntimeException ignored) {
                // 무시
            }
        }
    }

    private static void shutdownQuietly(TextToSpeech instance) {
        if (instance == null) {
            return;
        }
        try {
            instance.shutdown();
        } catch (RuntimeException ignored) {
            // 무시
        }
    }

    private boolean isBusy() {
        return speakCall != null || !waiters.isEmpty() || state == ST_INIT;
    }

    /** 하는 일이 없으면 엔진과의 연결을 끊습니다. 다음에 쓸 때 새로 연결해요. */
    private void releaseIfIdle() {
        if (isBusy() || state == ST_NONE) {
            return;
        }
        ttsHandler.removeCallbacks(idleRelease);
        releaseTts();
        state = ST_NONE;
    }

    /** 엔진을 쓸 때마다 불러서, 한동안 쓰지 않으면 연결을 끊도록 예약해 둡니다. */
    private void touch() {
        if (closed) {
            return;
        }
        ttsHandler.removeCallbacks(idleRelease);
        ttsHandler.postDelayed(idleRelease, IDLE_RELEASE_MS);
    }

    private void flushWaiters() {
        if (waiters.isEmpty()) {
            return;
        }
        List<Runnable> copy = new ArrayList<>(waiters);
        waiters.clear();
        for (Runnable waiter : copy) {
            try {
                waiter.run();
            } catch (RuntimeException ignored) {
                // 한 요청의 실패가 다른 요청의 응답을 막지 않게 합니다.
            }
        }
    }

    private void stopQuietly() {
        if (tts == null) {
            return;
        }
        try {
            tts.stop();
        } catch (RuntimeException ignored) {
            // 무시
        }
    }

    /** 기다리는 ttsSpeak 요청이 있으면 정확히 한 번 응답합니다. */
    private void resolveSpeak(boolean completed, String reason) {
        PluginCall call = speakCall;
        if (call == null) {
            return;
        }
        speakCall = null;
        speakId = null;
        speakToken = null;
        if (speakTimeout != null) {
            ttsHandler.removeCallbacks(speakTimeout);
            speakTimeout = null;
        }
        touch();
        finish(call, speakResult(completed, reason));
    }

    private JSObject statusObject() {
        boolean available = state == ST_READY && tts != null;
        return status(available, available && korean);
    }

    private static JSObject status(boolean available, boolean korean) {
        JSObject out = new JSObject();
        out.put("available", available);
        out.put("korean", korean);
        return out;
    }

    private static JSObject speakResult(boolean completed, String reason) {
        JSObject out = new JSObject();
        out.put("completed", completed);
        if (reason != null) {
            out.put("reason", reason);
        }
        return out;
    }

    /** 웹 쪽에 "이 token 의 발화를 읽기 시작했어요"를 알립니다. 응답(finish)과 같은 메인 스레드 순서로 보냅니다. */
    private void notifyStart(final String token) {
        final JSObject data = new JSObject();
        data.put("token", token);
        main.post(() -> {
            try {
                notifyListeners("ttsStart", data);
            } catch (RuntimeException ignored) {
                // WebView 가 이미 정리된 경우 등
            }
        });
    }

    /** 엔진 연결 대기 + 읽는 시간의 넉넉한 상한. 콜백이 끝내 오지 않는 엔진에서도 요청이 매달리지 않게 합니다. */
    private static long speakTimeoutMs(String text) {
        long estimate = INIT_TIMEOUT_MS + 4_000 + text.length() * 450L;
        return Math.min(estimate, 120_000);
    }

    private final class Progress extends UtteranceProgressListener {

        private final int gen;

        Progress(int gen) {
            this.gen = gen;
        }

        // 바인더 스레드에서 불립니다. tts 스레드로 넘겨서, 지금 기다리는 발화이고 웹 쪽이 token 을 줬을 때만 알립니다.
        @Override
        public void onStart(final String utteranceId) {
            post(() -> {
                if (gen == generation && utteranceId != null && utteranceId.equals(speakId) && speakToken != null) {
                    notifyStart(speakToken);
                }
            }, false);
        }

        @Override
        public void onDone(String utteranceId) {
            settle(utteranceId, true, null);
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onError(String utteranceId) {
            settle(utteranceId, false, "error");
        }

        @Override
        public void onError(String utteranceId, int errorCode) {
            settle(utteranceId, false, "error:" + errorCode);
        }

        @Override
        public void onStop(String utteranceId, boolean interrupted) {
            // 우리가 멈춘 경우(ttsStop·새 요청·앱이 가려짐·시간 초과)는 멈추기 전에 이미 응답했으므로, 여기까지 와서
            // 아직 기다리는 발화라면 엔진 쪽에서 끊은 것입니다. 끝까지 읽지 못한 "실패"로 알립니다.
            settle(utteranceId, false, "interrupted");
        }

        // 바인더 스레드에서 불립니다. tts 스레드로 넘겨서, 지금 기다리는 발화일 때만 응답합니다.
        private void settle(final String utteranceId, final boolean completed, final String reason) {
            post(() -> {
                if (gen == generation && utteranceId != null && utteranceId.equals(speakId)) {
                    resolveSpeak(completed, reason);
                }
            }, false);
        }
    }
}
