import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import '../services/auth_service.dart';
import '../services/firestore_sync_service.dart';
import 'connect_provider.dart';

class AuthProvider extends ChangeNotifier {
  final AuthService authService;
  final FirestoreSyncService syncService;

  User? _user;
  bool _isLoading = false;
  bool _isSyncing = false;
  DateTime? _lastSyncTime;
  String? _errorMessage;

  AuthProvider({
    required this.authService,
    required this.syncService,
  }) {
    _init();
  }

  User? get user => _user;
  bool get isAuthenticated => _user != null;
  bool get isLoading => _isLoading;
  bool get isSyncing => _isSyncing;
  DateTime? get lastSyncTime => _lastSyncTime;
  String? get errorMessage => _errorMessage;

  void _init() {
    authService.authStateChanges.listen((User? user) {
      _user = user;
      notifyListeners();
    });
  }

  Future<bool> signInWithGoogle() async {
    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final credential = await authService.signInWithGoogle();
      _user = credential?.user;
      _isLoading = false;
      notifyListeners();
      return _user != null;
    } catch (e) {
      _errorMessage = e.toString().replaceAll('Exception: ', '');
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  Future<void> signOut() async {
    _isLoading = true;
    notifyListeners();

    try {
      await authService.signOut();
      _user = null;
      _isLoading = false;
      notifyListeners();
    } catch (e) {
      _errorMessage = e.toString();
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<bool> syncToCloud(ConnectProvider connectProvider) async {
    if (_user == null) return false;

    _isSyncing = true;
    _errorMessage = null;
    notifyListeners();

    try {
      await syncService.saveToCloud(
        userId: _user!.uid,
        spaces: connectProvider.spaces,
        parts: connectProvider.allParts,
        allMemos: connectProvider.allChannelMemos,
        templates: connectProvider.templates,
      );

      _lastSyncTime = DateTime.now();
      _isSyncing = false;
      notifyListeners();
      return true;
    } catch (e) {
      _errorMessage = e.toString().replaceAll('Exception: ', '');
      _isSyncing = false;
      notifyListeners();
      return false;
    }
  }

  Future<bool> restoreFromCloud(ConnectProvider connectProvider) async {
    if (_user == null) return false;

    _isSyncing = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final data = await syncService.loadFromCloud(_user!.uid);
      if (data == null) {
        _errorMessage = 'クラウドにバックアップデータが見つかりませんでした';
        _isSyncing = false;
        notifyListeners();
        return false;
      }

      connectProvider.restoreAllData(
        spaces: data.spaces,
        parts: data.parts,
        allMemos: data.allMemos,
        templates: data.templates,
      );

      _lastSyncTime = data.updatedAt;
      _isSyncing = false;
      notifyListeners();
      return true;
    } catch (e) {
      _errorMessage = e.toString().replaceAll('Exception: ', '');
      _isSyncing = false;
      notifyListeners();
      return false;
    }
  }
}
