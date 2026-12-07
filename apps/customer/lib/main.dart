import 'package:flutter/material.dart';
import 'screens/splash.dart';

void main() {
  runApp(const AddisGoCustomerApp());
}

class AddisGoCustomerApp extends StatelessWidget {
  const AddisGoCustomerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Addis Go',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF00A884)),
        useMaterial3: true,
        inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder()),
      ),
      home: const SplashScreen(),
    );
  }
}
