import 'dart:convert';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';

class AuthService {
  final FirebaseAuth _auth = FirebaseAuth.instance;
  GoogleSignIn? _googleSignIn;

  User? get currentUser => _auth.currentUser;

  Stream<User?> get authStateChanges => _auth.authStateChanges();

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

  Future<UserCredential?> signInWithGoogle() async {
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

      return await _auth.signInWithCredential(credential);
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

  Future<void> signOut() async {
    try {
      final googleSignIn = await _getGoogleSignInInstance();
      await googleSignIn.signOut();
      await _auth.signOut();
    } catch (e) {
      debugPrint('Sign-Out Error: $e');
      rethrow;
    }
  }
}
