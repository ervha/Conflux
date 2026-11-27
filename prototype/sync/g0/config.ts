// G0 の接続先。ステージングの値は Web アプリの公開用の接続情報（秘密ではない）。
// 本番のプロジェクトは置かない。page.ts は、ここにないプロジェクトには接続しない。
export const STAGING = {
  apiKey: 'AIzaSyC8Ni9LEn6mJB6obtlJRHK5yOGX6aMOIQ0',
  authDomain: 'conflux-test-23667.firebaseapp.com',
  projectId: 'conflux-test-23667',
  storageBucket: 'conflux-test-23667.firebasestorage.app',
  messagingSenderId: '328541195395',
  appId: '1:328541195395:web:7de589c940631ad2525fb6',
};

// 試作Bと同じ。demo- のプロジェクトは実体がないので、エミュレータにしか届かない。
export const EMULATOR = {
  apiKey: 'demo-api-key',
  authDomain: 'demo-connect-sync.firebaseapp.com',
  projectId: 'demo-connect-sync',
};
