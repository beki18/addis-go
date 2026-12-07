import 'dart:async';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import '../services/api.dart';
import '../services/live_events.dart';
import 'otp_screen.dart';
import 'wizard_screen.dart';
import 'driver_home.dart';

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});
  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  @override
  void initState() { super.initState(); _boot(); }

  Future<void> _boot() async {
    await Api.init();
    if (Api.token == null) {
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const OtpScreen()));
      return;
    }
    try {
      final me = await Api.get('/me');
      await LiveEvents.connect();
      if (!mounted) return;
      final isDriver = me['user']?['role'] == 'driver';
      final hasDriverProfile = me['driver'] != null;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) =>
        isDriver && hasDriverProfile ? const DriverHome() : const WizardScreen()));
    } on ApiException catch (e) {
      if (e.status == 401) {
        await Api.saveToken(null);
        if (!mounted) return;
        Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const OtpScreen()));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Text('🚕', style: TextStyle(fontSize: 64)),
        SizedBox(height: 12),
        Text('Addis Go Driver', style: TextStyle(fontSize: 26, fontWeight: FontWeight.bold)),
        Text('Bid on rides · keep 100% of the fare'),
        SizedBox(height: 24),
        CircularProgressIndicator(),
      ])),
    );
  }
}
