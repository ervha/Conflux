import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';

class AuthService {
  FirebaseAuth? get _auth {
    if (Firebase.apps.isEmpty) return null;
    try {
      return FirebaseAuth.instance;
    } catch (_) {
      return null;
    }
  }

  GoogleSignIn? _googleSignIn;

  bool get isFirebaseAvailable => Firebase.apps.isNotEmpty && _auth != null;

  User? get currentUser => _auth?.currentUser;

  Stream<User?> get authStateChanges =>
      _auth?.authStateChanges() ?? const Stream.empty();

  Future<GoogleSignIn> _getGoogleSignInInstance() async {
    if (_googleSignIn != null) return _googleSignIn!;

    String? webClientId;
    try {
      final jsonStr = await rootBundle.loadString('android/app/google-services.json');
      final data = json.decode(jsonStr) as Map<String, dynamic>;
      final clients = data['client'] as List<dynamic>? ?? [];
      for (final client in clients) {
        final oauthClients = (client['oauth_client'] as List<dynamic>?) ?? [];
        for (final oc in oauthClients) {
          if (oc['client_type'] == 3) {
            webClientId = oc['client_id']?.toString();
            break;
          }
        }
      }
    } catch (_) {}

    _googleSignIn = GoogleSignIn(
      scopes: ['email', 'profile'],
      serverClientId: webClientId,
    );
    return _googleSignIn!;
  }

  Future<UserCredential?> checkRedirectResult() async {
    final auth = _auth;
    if (auth == null || !kIsWeb) return null;
    try {
      return await auth.getRedirectResult();
    } catch (e) {
      debugPrint('Redirect Result Error: $e');
      return null;
    }
  }

  Future<UserCredential?> signInWithGoogle() async {
    final auth = _auth;
    if (auth == null) {
      throw Exception('Firebaseが初期化されていないため、Googleサインインは現在利用できません。');
    }

    if (kIsWeb) {
      try {
        final googleProvider = GoogleAuthProvider();
        googleProvider.addScope('email');
        googleProvider.addScope('profile');
        googleProvider.setCustomParameters({'prompt': 'select_account'});
        await auth.signInWithRedirect(googleProvider);
        return null;
      } catch (e) {
        debugPrint('Web Google Sign-In Redirect Error: $e');
        final errStr = e.toString().toLowerCase();
        if (errStr.contains('unauthorized-domain') ||
            errStr.contains('auth-domain')) {
          throw Exception(
              'このドメインは Firebase Authentication で許可されていません。\nFirebase Console の「Authentication > Settings > 承認済みドメイン」にドメイン（例: ngs.reiun.com または localhost）を追加してください。');
        }
        throw Exception('Google サインインに失敗しました: $e');
      }
    }

    try {
      final googleSignIn = await _getGoogleSignInInstance();
      final GoogleSignInAccount? googleUser = await googleSignIn.signIn();
      if (googleUser == null) return null;

      final GoogleSignInAuthentication googleAuth =
          await googleUser.authentication;

      final OAuthCredential credential = GoogleAuthProvider.credential(
        accessToken: googleAuth.accessToken,
        idToken: googleAuth.idToken,
      );

      return await auth.signInWithCredential(credential);
    } catch (e) {
      debugPrint('Google Sign-In Error: $e');
      final errStr = e.toString();
      if (errStr.contains('10') || errStr.contains('DEVELOPER_ERROR')) {
        throw Exception('Firebase ConsoleでSHA-1フィンガープリントが登録されていないか、パッケージ名(com.reiun.connect)と一致していません。');
      } else if (errStr.contains('12500')) {
        throw Exception('Google Play Services のサインインに失敗しました。Googleアカウントまたはネットワークをご確認ください。');
      } else if (errStr.contains('network_error') || errStr.contains('7')) {
        throw Exception('ネットワーク接続エラーが発生しました。インターネット接続をご確認ください。');
      }
      rethrow;
    }
  }

  Future<User?> ensureAuthenticated() async {
    final auth = _auth;
    if (auth == null) return null;

    if (auth.currentUser != null) {
      return auth.currentUser;
    }

    try {
      final credential = await auth.signInAnonymously();
      return credential.user;
    } catch (e) {
      debugPrint('Anonymous Sign-In Error: $e');
      return null;
    }
  }

  Future<void> signOut() async {
    try {
      if (!kIsWeb) {
        final googleSignIn = await _getGoogleSignInInstance();
        await googleSignIn.signOut();
      }
      await _auth?.signOut();
    } catch (e) {
      debugPrint('Sign-Out Error: $e');
      rethrow;
    }
  }
}
