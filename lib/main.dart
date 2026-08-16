import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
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
    await Firebase.initializeApp().timeout(const Duration(seconds: 3));
  } catch (e) {
    debugPrint('Firebase init notice (offline fallback): $e');
  }

  final repository = await ConnectRepository.init();
  final authService = AuthService();
  final syncService = FirestoreSyncService();

  runApp(
    MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => ConnectProvider(repository)),
        ChangeNotifierProvider(create: (_) => SimulationController()),
        ChangeNotifierProvider(
          create: (_) => AuthProvider(
            authService: authService,
            syncService: syncService,
          ),
        ),
      ],
      child: const ConnectApp(),
    ),
  );
}

class ConnectApp extends StatelessWidget {
  const ConnectApp({super.key});

  @override
  Widget build(BuildContext context) {
    final themeMode = context.watch<ConnectProvider>().themeMode;

    return MaterialApp(
      title: 'PSO2NGS コネクト管理ツール',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: themeMode,
      home: const MainNavigationScreen(),
    );
  }
}
