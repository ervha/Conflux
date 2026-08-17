import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'firebase_options.dart';
import 'core/theme/app_theme.dart';
import 'providers/auth_provider.dart';
import 'providers/connect_provider.dart';
import 'providers/simulation_controller.dart';
import 'repositories/connect_repository.dart';
import 'services/auth_service.dart';
import 'services/firestore_sync_service.dart';
import 'ui/screens/main_navigation_screen.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  try {
    await Firebase.initializeApp(
      options: DefaultFirebaseOptions.currentPlatform,
    ).timeout(const Duration(seconds: 4));
  } catch (e) {
    debugPrint('Firebase init notice (offline fallback): $e');
  }

  final repository = await ConnectRepository.init();
  final authService = AuthService();
  final syncService = FirestoreSyncService();
  final connectProvider = ConnectProvider(repository);
  final authProvider = AuthProvider(
    authService: authService,
    syncService: syncService,
  );

  authProvider.registerConnectProvider(connectProvider);
  connectProvider.onDataChanged = () {
    authProvider.scheduleAutoSync(connectProvider);
  };

  if (kIsWeb) {
    _handleWebUrlShareCode(connectProvider);
  }

  runApp(
    MultiProvider(
      providers: [
        Provider.value(value: authService),
        ChangeNotifierProvider.value(value: connectProvider),
        ChangeNotifierProvider(create: (_) => SimulationController()),
        ChangeNotifierProvider.value(value: authProvider),
      ],
      child: const ConnectApp(),
    ),
  );
}

void _handleWebUrlShareCode(ConnectProvider provider) {
  try {
    final uri = Uri.base;
    final roomId = uri.queryParameters['room'] ?? uri.queryParameters['r'];
    final editCode = uri.queryParameters['edit'];
    final viewCode = uri.queryParameters['view'];

    if (roomId != null && roomId.trim().isNotEmpty) {
      final passcode = editCode ?? viewCode;
      provider.joinLiveRoom(
        roomId: roomId.trim(),
        passcode: passcode,
      );
      return;
    }

    final queryCode = uri.queryParameters['code'] ??
        uri.queryParameters['share'] ??
        uri.queryParameters['c'];

    String? code = queryCode;
    if (code == null && uri.fragment.isNotEmpty) {
      final fragment = uri.fragment;
      if (fragment.contains('code=')) {
        final params = Uri.splitQueryString(
            fragment.replaceFirst(RegExp(r'^[/?]+'), ''));
        code = params['code'] ?? params['share'] ?? params['c'];
      }
    }

    if (code != null && code.trim().isNotEmpty) {
      final spaceName = uri.queryParameters['name'] ?? '共有スペース';
      provider.importSpaceFromBase64(
        code.trim(),
        spaceName: spaceName,
      );
    }
  } catch (e) {
    debugPrint('Web URL share code parse error: $e');
  }
}

class ConnectApp extends StatelessWidget {
  const ConnectApp({super.key});

  @override
  Widget build(BuildContext context) {
    final themeMode = context.watch<ConnectProvider>().themeMode;

    return MaterialApp(
      title: 'Connect',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: themeMode,
      home: const MainNavigationScreen(),
    );
  }
}
