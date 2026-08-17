import 'dart:async';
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

  bool _autoSyncEnabled = true;
  Timer? _periodicSyncTimer;
  Timer? _debounceSyncTimer;
  ConnectProvider? _registeredConnectProvider;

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
  bool get autoSyncEnabled => _autoSyncEnabled;

  void _init() {
    authService.checkRedirectResult().then((credential) {
      if (credential?.user != null) {
        _user = credential!.user;
        if (_autoSyncEnabled) {
          _startPeriodicSyncTimer();
        }
        notifyListeners();
      }
    });

    authService.authStateChanges.listen((User? user) {
      _user = user;
      if (_user != null) {
        _startPeriodicSyncTimer();
      } else {
        _stopPeriodicSyncTimer();
      }
      notifyListeners();
    });
  }

  void registerConnectProvider(ConnectProvider connectProvider) {
    _registeredConnectProvider = connectProvider;
    if (_user != null && _autoSyncEnabled) {
      _startPeriodicSyncTimer();
    }
  }

  void setAutoSyncEnabled(bool enabled) {
    _autoSyncEnabled = enabled;
    if (enabled && _user != null) {
      _startPeriodicSyncTimer();
    } else {
      _stopPeriodicSyncTimer();
    }
    notifyListeners();
  }

  void _startPeriodicSyncTimer() {
    _stopPeriodicSyncTimer();
    if (!_autoSyncEnabled || _user == null) return;

    _periodicSyncTimer = Timer.periodic(const Duration(minutes: 2), (_) {
      if (_user != null &&
          _autoSyncEnabled &&
          _registeredConnectProvider != null &&
          !_isSyncing) {
        syncToCloudSilent(_registeredConnectProvider!);
      }
    });
  }

  void _stopPeriodicSyncTimer() {
    _periodicSyncTimer?.cancel();
    _periodicSyncTimer = null;
    _debounceSyncTimer?.cancel();
    _debounceSyncTimer = null;
  }

  void scheduleAutoSync(ConnectProvider connectProvider) {
    _registeredConnectProvider = connectProvider;
    if (!_autoSyncEnabled || _user == null) return;

    _debounceSyncTimer?.cancel();
    _debounceSyncTimer = Timer(const Duration(seconds: 4), () {
      if (_user != null && _autoSyncEnabled && !_isSyncing) {
        syncToCloudSilent(connectProvider);
      }
    });
  }

  Future<void> syncToCloudSilent(ConnectProvider connectProvider) async {
    if (_user == null || _isSyncing) return;

    _isSyncing = true;
    notifyListeners();

    try {
      await syncService.saveToCloud(
        userId: _user!.uid,
        spaces: connectProvider.spaces,
        parts: connectProvider.allParts,
        allMemos: connectProvider.allChannelMemos,
      );

      _lastSyncTime = DateTime.now();
      _isSyncing = false;
      notifyListeners();
    } catch (e) {
      debugPrint('Silent Auto Sync Error: $e');
      _isSyncing = false;
      notifyListeners();
    }
  }

  Future<bool> signInWithGoogle() async {
    _isLoading = true;
    _errorMessage = null;
    notifyListeners();

    try {
      final credential = await authService.signInWithGoogle();
      _user = credential?.user;
      _isLoading = false;
      if (_user != null && _autoSyncEnabled) {
        _startPeriodicSyncTimer();
      }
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
      _stopPeriodicSyncTimer();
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

  @override
  void dispose() {
    _stopPeriodicSyncTimer();
    super.dispose();
  }
}
