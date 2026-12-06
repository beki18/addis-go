import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../services/api.dart';
import '../../services/live_events.dart';
import '../profile_complete_screen.dart';
import '../customer/customer_home.dart';
import '../driver/driver_home.dart';

/// Phone + OTP entry — the app decides itself whether this phone is a
/// customer or a driver (server returns the role in /me).
class OtpScreen extends StatefulWidget {
  const OtpScreen({super.key});
  @override
  State<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends State<OtpScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  bool _codeSent = false;
  bool _busy = false;
  String? _devCode;

  Future<void> _requestCode() async {
    setState(() => _busy = true);
    try {
      final r = await Api.post('/auth/request-otp', {'phone': _phone.text});
      setState(() { _codeSent = true; _devCode = r['devCode']; });
    } on ApiException catch (e) {
      _err(e.message);
    } finally { setState(() => _busy = false); }
  }

  Future<void> _verify() async {
    setState(() => _busy = true);
    try {
      final r = await Api.post('/auth/verify-otp',
          {'phone': _phone.text, 'code': _code.text});
      await Api.saveToken(r['token']);
      await LiveEvents.connect();
      if (!mounted) return;
      if (r['mustComplete'] == 'profile') {
        Navigator.pushReplacement(context,
            MaterialPageRoute(builder: (_) => const ProfileCompleteScreen()));
      } else {
        final me = await Api.get('/me');
        final isDriver = me['user']['role'] == 'driver';
        if (!mounted) return;
        Navigator.pushReplacement(context, MaterialPageRoute(
            builder: (_) => isDriver ? const DriverHome() : const CustomerHome()));
      }
    } on ApiException catch (e) {
      _err(e.message);
    } finally { if (mounted) setState(() => _busy = false); }
  }

  void _err(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Addis Go')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Welcome 👋',
              style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold)),
          const SizedBox(height: 6),
          const Text('Sign in with your phone number. We SMS you a 4-digit code.'),
          const SizedBox(height: 24),
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(
                labelText: 'Phone', prefixText: '+251 ', hintText: '9X XXX XXXX'),
          ),
          const SizedBox(height: 12),
          if (_codeSent) ...[
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 4,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(labelText: 'SMS code'),
            ),
            if (_devCode != null)
              Text('Dev code: $_devCode (remove in production build)',
                  style: const TextStyle(fontSize: 12, color: Colors.orange)),
            const SizedBox(height: 12),
            FilledButton(onPressed: _busy ? null : _verify,
                child: _busy ? const LinearProgressIndicator() : const Text('Verify & continue')),
          ] else
            FilledButton(onPressed: _busy ? null : _requestCode,
                child: _busy ? const LinearProgressIndicator() : const Text('Send code')),
          const Spacer(),
          const Text('Drivers: after signing in, register from the Driver tab to apply.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: Colors.grey)),
        ]),
      ),
    );
  }
}
