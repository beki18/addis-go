import 'package:flutter/material.dart';
import '../../services/api.dart';
import 'customer/customer_home.dart';
import 'driver/driver_home.dart';

/// Name + optional Fayda for customers (Fayda mandatory only for drivers,
/// the driver wizard collects it separately).
class ProfileCompleteScreen extends StatefulWidget {
  const ProfileCompleteScreen({super.key});
  @override
  State<ProfileCompleteScreen> createState() => _ProfileCompleteScreenState();
}

class _ProfileCompleteScreenState extends State<ProfileCompleteScreen> {
  final _name = TextEditingController();
  final _fayda = TextEditingController();
  bool _busy = false;

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      final r = await Api.post('/auth/complete-profile',
          {'name': _name.text, 'fayda': _fayda.text});
      if (!mounted) return;
      final role = r['user']['role'];
      Navigator.pushReplacement(context, MaterialPageRoute(
          builder: (_) => role == 'driver'
              ? const DriverHome()
              : const CustomerHome()));
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Your profile')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TextField(controller: _name,
              decoration: const InputDecoration(labelText: 'Full name')),
          const SizedBox(height: 12),
          TextField(controller: _fayda,
              keyboardType: TextInputType.number, maxLength: 12,
              decoration: const InputDecoration(
                  labelText: 'Fayda ID (optional for customers)',
                  helperText: '12 digits. Verified riders get higher driver acceptance.')),
          const SizedBox(height: 20),
          FilledButton(onPressed: _busy ? null : _submit,
              child: _busy ? const LinearProgressIndicator() : const Text('Continue')),
        ]),
      ),
    );
  }
}
