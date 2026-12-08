import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../services/api.dart';
import 'profile_screen.dart';
import 'home_screen.dart';

/// Phone + OTP login for the customer app.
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
    } finally { if (mounted) setState(() => _busy = false); }
  }

  Future<void> _verify() async {
    setState(() => _busy = true);
    try {
      final r = await Api.post('/auth/verify-otp', {'phone': _phone.text, 'code': _code.text});
      await Api.saveToken(r['token']);
      if (!mounted) return;
      if (r['mustComplete'] == 'profile') {
        Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const ProfileScreen()));
      } else {
        Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const HomeScreen()));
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
      appBar: AppBar(title: const Text('Addis Go — Customer')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Welcome 👋', style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold)),
          const SizedBox(height: 6),
          const Text('Sign in with your phone. We SMS you a 4-digit code.'),
          const SizedBox(height: 24),
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Phone', prefixText: '+251 '),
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
              Text('Dev code: $_devCode (dev builds only)',
                  style: const TextStyle(fontSize: 12, color: Colors.orange)),
            const SizedBox(height: 12),
            FilledButton(onPressed: _busy ? null : _verify,
                child: _busy ? const LinearProgressIndicator() : const Text('Verify & continue')),
          ] else
            FilledButton(onPressed: _busy ? null : _requestCode,
                child: _busy ? const LinearProgressIndicator() : const Text('Send code')),
        ]),
      ),
    );
  }
}
