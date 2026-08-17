import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

class DefaultFirebaseOptions {
  static FirebaseOptions get currentPlatform {
    if (kIsWeb) {
      return web;
    }
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      default:
        return web;
    }
  }

  static const FirebaseOptions web = FirebaseOptions(
    apiKey: 'AIzaSyCX1Yxb_9nqS3iL0daOoCoL46ZiZ5JH1EM',
    appId: '1:957693044847:web:0726c323e5473b7b28059a',
    messagingSenderId: '957693044847',
    projectId: 'connect-4fa3c',
    authDomain: 'connect-4fa3c.firebaseapp.com',
    storageBucket: 'connect-4fa3c.firebasestorage.app',
  );

  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyCX1Yxb_9nqS3iL0daOoCoL46ZiZ5JH1EM',
    appId: '1:957693044847:android:0726c323e5473b7b28059a',
    messagingSenderId: '957693044847',
    projectId: 'connect-4fa3c',
    storageBucket: 'connect-4fa3c.firebasestorage.app',
  );
}
