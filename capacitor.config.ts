import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.lucid.dreamapp',
  appName: '루시드',
  webDir: 'dist',
  // 시작할 때 흰 화면이 번쩍이지 않도록 웹뷰 배경을 밤하늘 색으로
  backgroundColor: '#0b1026',
  android: {
    backgroundColor: '#0b1026',
    // 앱 코드(ES2020)가 돌아가는 가장 낮은 WebView. 이보다 낮으면 index.html 의 안내가 대신 보입니다.
    minWebViewVersion: 80,
  },
  plugins: {
    SystemBars: {
      // 상태바/제스처바 영역을 --safe-area-inset-* CSS 변수로 전달 (styles/app.css 에서 사용)
      insetsHandling: 'css',
      // index.html 이 viewport-fit=cover 임을 미리 알려서 첫 화면에서 레이아웃이 밀리지 않게
      initialViewportFitValueHint: 'cover',
      // 어두운 배경 위의 밝은 아이콘
      style: 'DARK',
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_lucid',
      iconColor: '#8B7CF6',
    },
  },
}

export default config
